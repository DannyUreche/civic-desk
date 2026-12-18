package ro.civicdesk.caseservice.analytics;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Set;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import ro.civicdesk.caseservice.common.CurrentUser;

/**
 * Where requests spend their time (ADR 0032), for heads of department. The case timeline is cut into phases by the
 * events that move a request from one party to another: the automatic pre-check, the department's queue, the clerk,
 * the citizen and the head's approval. Each phase lasts until the next such event, or until now while the request is
 * still in it. Everything is computed in SQL from {@code case_event}; nothing new is recorded.
 */
@Service
public class ProcessAnalytics {

    public static final Set<Integer> PERIODS = Set.of(30, 90, 365);
    static final int STUCK_LIMIT = 5;

    /** Which phase each event starts; events not listed (payment, SLA breach) do not move the request. */
    private static final String PHASES = """
            WITH phase_events AS (
                SELECT e.case_id, e.created_at, e.id,
                       CASE
                           WHEN e.event_type = 'SUBMITTED' THEN 'PRE_CHECK'
                           WHEN e.event_type IN ('PRE_CHECK_COMPLETED', 'RELEASED') THEN 'QUEUE'
                           WHEN e.event_type IN ('ASSIGNED', 'INFO_PROVIDED', 'RETURNED_FOR_REVIEW') THEN 'CLERK'
                           WHEN e.event_type = 'INFO_REQUESTED' THEN 'CITIZEN'
                           WHEN e.event_type = 'DECISION_PROPOSED' THEN 'APPROVAL'
                           WHEN e.event_type IN ('APPROVED', 'REJECTED') THEN 'DONE'
                       END AS phase
                FROM case_event e
                JOIN civic_case c ON c.id = e.case_id
                WHERE c.department IN (:departments) AND c.submitted_at >= :since
                  AND e.event_type IN ('SUBMITTED', 'PRE_CHECK_COMPLETED', 'RELEASED', 'ASSIGNED', 'INFO_PROVIDED',
                                       'RETURNED_FOR_REVIEW', 'INFO_REQUESTED', 'DECISION_PROPOSED', 'APPROVED',
                                       'REJECTED')
            ), spans AS (
                SELECT case_id, phase, created_at AS started_at,
                       lead(created_at) OVER (PARTITION BY case_id ORDER BY created_at, id) AS ended_at
                FROM phase_events
            )
            """;

    private final JdbcClient jdbc;
    private final Clock clock;

    public ProcessAnalytics(JdbcClient jdbc, Clock clock) {
        this.jdbc = jdbc;
        this.clock = clock;
    }

    /** Hours are medians and 90th percentiles of finished spans; "current" are requests in the phase right now. */
    public record PhaseStats(String phase, long finished, BigDecimal medianHours, BigDecimal p90Hours, long current,
            BigDecimal oldestCurrentHours) {
    }

    public record TypeStats(String requestType, long submitted, long decided, BigDecimal medianDays,
            BigDecimal onTimePercent) {
    }

    /** An open request that has been in its phase the longest: what a head may want to look at first. */
    public record Stuck(UUID caseId, String registrationNumber, String requestType, String phase, BigDecimal hours,
            String assigneeName) {
    }

    public record Report(int days, long submitted, long decided, BigDecimal medianDaysToDecision, List<PhaseStats> phases,
            List<TypeStats> types, List<Stuck> stuck) {
    }

    @Transactional(readOnly = true)
    public Report report(CurrentUser head, int days) {
        Instant now = clock.instant();
        Instant since = now.minus(Duration.ofDays(days));
        if (head.departments().isEmpty()) {
            return new Report(days, 0, 0, null, List.of(), List.of(), List.of());
        }
        List<PhaseStats> phases = jdbc.sql(PHASES + """
                        SELECT phase,
                               count(*) FILTER (WHERE ended_at IS NOT NULL) AS finished,
                               percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM ended_at - started_at))
                                   FILTER (WHERE ended_at IS NOT NULL) / 3600 AS median_hours,
                               percentile_cont(0.9) WITHIN GROUP (ORDER BY extract(epoch FROM ended_at - started_at))
                                   FILTER (WHERE ended_at IS NOT NULL) / 3600 AS p90_hours,
                               count(*) FILTER (WHERE ended_at IS NULL) AS current,
                               max(extract(epoch FROM :now - started_at)) FILTER (WHERE ended_at IS NULL) / 3600
                                   AS oldest_hours
                        FROM spans WHERE phase <> 'DONE'
                        GROUP BY phase
                        ORDER BY array_position(ARRAY['PRE_CHECK', 'QUEUE', 'CLERK', 'CITIZEN', 'APPROVAL'], phase)
                        """)
                .param("departments", head.departments()).param("since", Timestamp.from(since))
                .param("now", Timestamp.from(now))
                .query((rs, row) -> new PhaseStats(rs.getString("phase"), rs.getLong("finished"),
                        round(rs.getBigDecimal("median_hours")), round(rs.getBigDecimal("p90_hours")),
                        rs.getLong("current"), round(rs.getBigDecimal("oldest_hours"))))
                .list();

        List<TypeStats> types = jdbc.sql("""
                        SELECT request_type_code, count(*) AS submitted,
                               count(*) FILTER (WHERE closed_at IS NOT NULL) AS decided,
                               percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM closed_at - submitted_at))
                                   FILTER (WHERE closed_at IS NOT NULL) / 86400 AS median_days,
                               100.0 * count(*) FILTER (WHERE closed_at IS NOT NULL AND sla_breached_at IS NULL)
                                   / NULLIF(count(*) FILTER (WHERE closed_at IS NOT NULL), 0) AS on_time
                        FROM civic_case
                        WHERE department IN (:departments) AND status <> 'DRAFT' AND submitted_at >= :since
                        GROUP BY request_type_code
                        ORDER BY submitted DESC, request_type_code
                        """)
                .param("departments", head.departments()).param("since", Timestamp.from(since))
                .query((rs, row) -> new TypeStats(rs.getString("request_type_code"), rs.getLong("submitted"),
                        rs.getLong("decided"), round(rs.getBigDecimal("median_days")), round(rs.getBigDecimal("on_time"))))
                .list();

        List<Stuck> stuck = jdbc.sql(PHASES + """
                        SELECT s.case_id, c.registration_number, c.request_type_code, s.phase, c.assignee_name,
                               extract(epoch FROM :now - s.started_at) / 3600 AS hours
                        FROM spans s JOIN civic_case c ON c.id = s.case_id
                        WHERE s.ended_at IS NULL AND s.phase <> 'DONE' AND c.closed_at IS NULL
                        ORDER BY s.started_at
                        LIMIT :limit
                        """)
                .param("departments", head.departments()).param("since", Timestamp.from(since))
                .param("now", Timestamp.from(now)).param("limit", STUCK_LIMIT)
                .query((rs, row) -> new Stuck(rs.getObject("case_id", UUID.class), rs.getString("registration_number"),
                        rs.getString("request_type_code"), rs.getString("phase"), round(rs.getBigDecimal("hours")),
                        rs.getString("assignee_name")))
                .list();

        long submitted = types.stream().mapToLong(TypeStats::submitted).sum();
        long decided = types.stream().mapToLong(TypeStats::decided).sum();
        BigDecimal medianDays = jdbc.sql("""
                        SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM closed_at - submitted_at))
                                   / 86400
                        FROM civic_case
                        WHERE department IN (:departments) AND closed_at IS NOT NULL AND submitted_at >= :since
                        """)
                .param("departments", head.departments()).param("since", Timestamp.from(since))
                .query(BigDecimal.class).optional().map(ProcessAnalytics::round).orElse(null);
        return new Report(days, submitted, decided, medianDays, phases, types, stuck);
    }

    private static BigDecimal round(BigDecimal value) {
        return value == null ? null : value.setScale(1, RoundingMode.HALF_UP);
    }
}
