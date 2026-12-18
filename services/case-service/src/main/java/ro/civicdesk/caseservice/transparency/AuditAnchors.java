package ro.civicdesk.caseservice.transparency;

import java.sql.Date;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import ro.civicdesk.caseservice.config.TimeConfig;

/**
 * Daily anchors of the audit chain (ADR 0031). After a day ends, the hash of its last audit entry is recorded and
 * published. The chain makes every later hash depend on it, so whoever saved an anchor can detect a rewrite of the
 * history before it, even one by someone with write access to the database who recomputed the whole chain.
 */
@Service
public class AuditAnchors {

    /** Days caught up after downtime; older gaps stay gaps (there is nothing to anchor retroactively with trust). */
    static final int CATCH_UP_DAYS = 7;
    static final int PUBLISHED_DAYS = 90;

    private final JdbcClient jdbc;
    private final Clock clock;

    public AuditAnchors(JdbcClient jdbc, Clock clock) {
        this.jdbc = jdbc;
        this.clock = clock;
    }

    public record Anchor(LocalDate day, long lastEntryId, String lastHash, long entries, Instant anchoredAt) {
    }

    /** Anchors every finished day of the last week that has none yet; runs hourly, so a missed midnight is caught up. */
    @Scheduled(fixedDelayString = "PT1H", initialDelayString = "PT1M")
    @Transactional
    public int anchorFinishedDays() {
        LocalDate today = LocalDate.now(clock.withZone(TimeConfig.ROMANIA));
        int added = 0;
        for (LocalDate day = today.minusDays(CATCH_UP_DAYS); day.isBefore(today); day = day.plusDays(1)) {
            added += anchor(day) ? 1 : 0;
        }
        return added;
    }

    private boolean anchor(LocalDate day) {
        Instant end = day.plusDays(1).atStartOfDay(TimeConfig.ROMANIA).toInstant();
        Optional<Last> last = jdbc.sql("""
                        SELECT id, hash, (SELECT count(*) FROM audit_log a WHERE a.id <= l.id) AS entries
                        FROM audit_log l WHERE occurred_at < :end ORDER BY id DESC LIMIT 1
                        """)
                .param("end", Timestamp.from(end))
                .query((rs, row) -> new Last(rs.getLong("id"), rs.getString("hash"), rs.getLong("entries")))
                .optional();
        if (last.isEmpty()) {
            return false;
        }
        return jdbc.sql("""
                        INSERT INTO audit_anchor (day, last_entry_id, last_hash, entries, anchored_at)
                        VALUES (:day, :id, :hash, :entries, :now) ON CONFLICT (day) DO NOTHING
                        """)
                .param("day", Date.valueOf(day)).param("id", last.get().id()).param("hash", last.get().hash())
                .param("entries", last.get().entries()).param("now", Timestamp.from(clock.instant()))
                .update() == 1;
    }

    private record Last(long id, String hash, long entries) {
    }

    @Transactional(readOnly = true)
    public List<Anchor> published() {
        return jdbc.sql("SELECT * FROM audit_anchor ORDER BY day DESC LIMIT :limit")
                .param("limit", PUBLISHED_DAYS)
                .query((rs, row) -> new Anchor(rs.getDate("day").toLocalDate(), rs.getLong("last_entry_id"),
                        rs.getString("last_hash"), rs.getLong("entries"), rs.getTimestamp("anchored_at").toInstant()))
                .list();
    }

    /** The first anchored day whose entry no longer has the published hash or position; null when all hold. */
    @Transactional(readOnly = true)
    public LocalDate firstBrokenAnchor() {
        return jdbc.sql("""
                        SELECT x.day FROM audit_anchor x
                        LEFT JOIN audit_log l ON l.id = x.last_entry_id
                        WHERE l.hash IS DISTINCT FROM x.last_hash
                           OR (SELECT count(*) FROM audit_log a WHERE a.id <= x.last_entry_id) <> x.entries
                        ORDER BY x.day LIMIT 1
                        """)
                .query((rs, row) -> rs.getDate("day").toLocalDate())
                .optional().orElse(null);
    }
}
