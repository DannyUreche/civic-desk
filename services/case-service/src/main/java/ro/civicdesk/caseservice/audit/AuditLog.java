package ro.civicdesk.caseservice.audit;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import tools.jackson.databind.json.JsonMapper;

/**
 * Append-only, hash-chained audit trail (ADR 0009). Each row stores
 * {@code SHA-256(previous hash + row content)}, so editing or deleting a row breaks the chain.
 * The database also rejects UPDATE and DELETE with a trigger.
 */
@Service
public class AuditLog {

    static final String GENESIS = "0".repeat(64);
    /** Arbitrary constant: the advisory lock that serializes appends, so the chain never forks. */
    private static final long CHAIN_LOCK = 0x43_44_41_55_44_49_54L; // "CDAUDIT"
    private static final int MAX_PAGE_SIZE = 100;
    private static final int VERIFY_BATCH = 1000;

    private final JdbcClient jdbc;
    private final JsonMapper jsonMapper;
    private final Clock clock;

    public AuditLog(JdbcClient jdbc, JsonMapper jsonMapper, Clock clock) {
        this.jdbc = jdbc;
        this.jsonMapper = jsonMapper;
        this.clock = clock;
    }

    public record Entry(long id, Instant occurredAt, String actorId, String actorName, String actorRoles,
            String action, String entityType, String entityId, String details, String prevHash, String hash) {
    }

    public record EntryPage(List<Entry> items, int page, int size) {
    }

    /** firstBrokenId is null when the whole chain is intact. */
    public record Verification(boolean valid, long checkedEntries, Long firstBrokenId) {
    }

    /** Part of the caller's transaction: if the business change rolls back, so does its audit entry. */
    @Transactional(propagation = Propagation.MANDATORY)
    public void append(Actor actor, String action, String entityType, String entityId, Map<String, ?> details) {
        jdbc.sql("SELECT pg_advisory_xact_lock(:key)").param("key", CHAIN_LOCK).query().singleValue();
        String prevHash = jdbc.sql("SELECT hash FROM audit_log ORDER BY id DESC LIMIT 1")
                .query(String.class).optional().orElse(GENESIS);

        // PostgreSQL keeps microseconds: hash exactly what will be read back.
        Instant occurredAt = clock.instant().truncatedTo(ChronoUnit.MICROS);
        String detailsJson = jsonMapper.writeValueAsString(new TreeMap<>(details));
        String roles = actor.rolesText();
        String hash = hash(prevHash, occurredAt, actor.id(), actor.name(), roles, action, entityType, entityId,
                detailsJson);

        jdbc.sql("""
                INSERT INTO audit_log (occurred_at, actor_id, actor_name, actor_roles, action, entity_type,
                                       entity_id, details, prev_hash, hash)
                VALUES (:occurredAt, :actorId, :actorName, :roles, :action, :entityType, :entityId, :details,
                        :prevHash, :hash)
                """)
                .param("occurredAt", Timestamp.from(occurredAt))
                .param("actorId", actor.id())
                .param("actorName", actor.name())
                .param("roles", roles)
                .param("action", action)
                .param("entityType", entityType)
                .param("entityId", entityId)
                .param("details", detailsJson)
                .param("prevHash", prevHash)
                .param("hash", hash)
                .update();
    }

    @Transactional(readOnly = true)
    public EntryPage list(String entityType, String entityId, int page, int size) {
        int safeSize = Math.clamp(size, 1, MAX_PAGE_SIZE);
        int safePage = Math.max(page, 0);
        List<Entry> items = jdbc.sql("""
                SELECT * FROM audit_log
                WHERE (CAST(:entityType AS VARCHAR) IS NULL OR entity_type = :entityType)
                  AND (CAST(:entityId AS VARCHAR) IS NULL OR entity_id = :entityId)
                ORDER BY id DESC
                LIMIT :limit OFFSET :offset
                """)
                .param("entityType", entityType)
                .param("entityId", entityId)
                .param("limit", safeSize)
                .param("offset", safePage * safeSize)
                .query(this::mapEntry)
                .list();
        return new EntryPage(items, safePage, safeSize);
    }

    /** Recomputes every hash from the first row; reports the first row whose content or link was changed. */
    @Transactional(readOnly = true)
    public Verification verify() {
        String expectedPrev = GENESIS;
        long lastId = 0;
        long checked = 0;
        while (true) {
            List<Entry> batch = jdbc.sql("SELECT * FROM audit_log WHERE id > :lastId ORDER BY id LIMIT :limit")
                    .param("lastId", lastId)
                    .param("limit", VERIFY_BATCH)
                    .query(this::mapEntry)
                    .list();
            if (batch.isEmpty()) {
                return new Verification(true, checked, null);
            }
            for (Entry e : batch) {
                String recomputed = hash(e.prevHash(), e.occurredAt(), e.actorId(), e.actorName(), e.actorRoles(),
                        e.action(), e.entityType(), e.entityId(), e.details());
                if (!e.prevHash().equals(expectedPrev) || !e.hash().equals(recomputed)) {
                    return new Verification(false, checked, e.id());
                }
                expectedPrev = e.hash();
                lastId = e.id();
                checked++;
            }
        }
    }

    private Entry mapEntry(java.sql.ResultSet rs, int rowNum) throws java.sql.SQLException {
        return new Entry(rs.getLong("id"), rs.getTimestamp("occurred_at").toInstant(), rs.getString("actor_id"),
                rs.getString("actor_name"), rs.getString("actor_roles"), rs.getString("action"),
                rs.getString("entity_type"), rs.getString("entity_id"), rs.getString("details"),
                rs.getString("prev_hash"), rs.getString("hash"));
    }

    static String hash(String prevHash, Instant occurredAt, String actorId, String actorName, String roles,
            String action, String entityType, String entityId, String details) {
        // Fields joined with a separator that cannot appear unescaped in them (unit separator).
        String content = String.join("\u001F", prevHash, occurredAt.toString(), actorId, actorName, roles, action,
                entityType, entityId, details);
        try {
            MessageDigest sha256 = MessageDigest.getInstance("SHA-256");
            return HexFormat.of().formatHex(sha256.digest(content.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 is always available in the JDK", e);
        }
    }
}
