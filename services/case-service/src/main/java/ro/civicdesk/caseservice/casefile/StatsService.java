package ro.civicdesk.caseservice.casefile;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import ro.civicdesk.caseservice.common.CurrentUser;

/**
 * Aggregate figures: public ones for the home page (no personal data, totals only) and the work
 * dashboard of a clerk, limited to the departments in the token like every back-office query.
 */
@Service
public class StatsService {

    /** Days shown in the dashboard chart, today included. */
    static final int CHART_DAYS = 14;

    private static final String CLOSED = "('APPROVED', 'REJECTED', 'ISSUED')";

    private final JdbcClient jdbc;
    private final Clock clock;

    public StatsService(JdbcClient jdbc, Clock clock) {
        this.jdbc = jdbc;
        this.clock = clock;
    }

    public record PublicStats(long submittedTotal, long resolvedTotal, BigDecimal averageResolutionDays,
            long serviceCount) {
    }

    public record DayCount(LocalDate date, long count) {
    }

    public record DashboardStats(long unassigned, long mine, long overdue, long awaitingApproval,
            long resolvedLast7Days, List<DayCount> submittedPerDay) {
    }

    @Transactional(readOnly = true)
    public PublicStats publicStats() {
        long submitted = jdbc.sql("SELECT count(*) FROM civic_case WHERE status <> 'DRAFT'")
                .query(Long.class).single();
        long resolved = jdbc.sql("SELECT count(*) FROM civic_case WHERE status IN " + CLOSED)
                .query(Long.class).single();
        Double averageSeconds = jdbc.sql("""
                SELECT avg(extract(epoch FROM closed_at - submitted_at)) FROM civic_case
                WHERE status IN %s AND closed_at IS NOT NULL AND submitted_at IS NOT NULL
                """.formatted(CLOSED)).query(Double.class).optional().orElse(null);
        long services = jdbc.sql("SELECT count(*) FROM request_type WHERE active").query(Long.class).single();
        BigDecimal averageDays = averageSeconds == null ? null
                : BigDecimal.valueOf(averageSeconds / 86_400).setScale(1, RoundingMode.HALF_UP);
        return new PublicStats(submitted, resolved, averageDays, services);
    }

    @Transactional(readOnly = true)
    public DashboardStats dashboard(CurrentUser user) {
        Set<String> departments = user.departments();
        if (departments.isEmpty()) {
            return new DashboardStats(0, 0, 0, 0, 0, emptyDays(today()));
        }
        Instant now = clock.instant();
        long unassigned = count("status = 'IN_REVIEW' AND assignee_id IS NULL", departments, Map.of());
        long mine = count("status IN ('IN_REVIEW', 'NEEDS_INFO') AND assignee_id = :me", departments,
                Map.of("me", user.id()));
        long overdue = count("sla_breached_at IS NOT NULL AND closed_at IS NULL", departments, Map.of());
        long approvals = count("status = 'PENDING_APPROVAL'", departments, Map.of());
        long resolved = count("status IN " + CLOSED + " AND closed_at >= :since", departments,
                Map.of("since", Timestamp.from(now.minus(Duration.ofDays(7)))));
        return new DashboardStats(unassigned, mine, overdue, approvals, resolved, perDay(departments));
    }

    /** Days of reports shown on the public issue map. */
    static final int MAP_DAYS = 365;

    /** Upper bound of pins, so the public endpoint stays cheap. */
    static final int MAP_LIMIT = 500;

    /**
     * One reported issue on the public map: category, place and whether it is solved. Nothing that names the
     * reporter: no description, address, registration number or applicant. Coordinates are rounded to 4 decimals
     * (about 10 m), enough to find a pothole, not to point at a front door.
     */
    public record IssuePin(String category, BigDecimal lat, BigDecimal lng, boolean resolved, LocalDate reportedOn,
            /** The report plus the citizens who supported it instead of filing a duplicate (ADR 0024). */
            long reports) {
    }

    @Transactional(readOnly = true)
    public List<IssuePin> issueMap() {
        Instant since = clock.instant().minus(Duration.ofDays(MAP_DAYS));
        return jdbc.sql("""
                SELECT form_data->>'category' AS category,
                       round((form_data->'location'->>'lat')::numeric, 4) AS lat,
                       round((form_data->'location'->>'lng')::numeric, 4) AS lng,
                       status IN ('APPROVED', 'ISSUED') AS resolved,
                       submitted_at,
                       1 + (SELECT count(*) FROM issue_support s WHERE s.case_id = civic_case.id) AS reports
                FROM civic_case
                WHERE request_type_code = 'PUBLIC_ISSUE_REPORT'
                  AND status NOT IN ('DRAFT', 'REJECTED')
                  AND submitted_at >= :since
                  AND jsonb_typeof(form_data->'location'->'lat') = 'number'
                  AND jsonb_typeof(form_data->'location'->'lng') = 'number'
                ORDER BY submitted_at DESC
                LIMIT :limit
                """)
                .param("since", Timestamp.from(since))
                .param("limit", MAP_LIMIT)
                .query((rs, row) -> new IssuePin(rs.getString("category"), rs.getBigDecimal("lat"),
                        rs.getBigDecimal("lng"), rs.getBoolean("resolved"),
                        LocalDate.ofInstant(rs.getTimestamp("submitted_at").toInstant(), clock.getZone()),
                        rs.getLong("reports")))
                .list();
    }

    private long count(String condition, Set<String> departments, Map<String, Object> params) {
        return jdbc.sql("SELECT count(*) FROM civic_case WHERE department IN (:departments) AND " + condition)
                .param("departments", departments)
                .params(params)
                .query(Long.class).single();
    }

    /** Submissions per local calendar day, oldest first, days without any shown as zero. */
    private List<DayCount> perDay(Set<String> departments) {
        LocalDate today = today();
        ZoneId zone = clock.getZone();
        LocalDate first = today.minusDays(CHART_DAYS - 1L);
        Map<LocalDate, Long> counts = new HashMap<>();
        jdbc.sql("""
                SELECT (submitted_at AT TIME ZONE :zone)::date AS day, count(*) AS n FROM civic_case
                WHERE department IN (:departments) AND submitted_at >= :from
                GROUP BY 1
                """)
                .param("zone", zone.getId())
                .param("departments", departments)
                .param("from", Timestamp.from(first.atStartOfDay(zone).toInstant()))
                .query((rs, i) -> Map.entry(rs.getObject("day", LocalDate.class), rs.getLong("n")))
                .list()
                .forEach(e -> counts.put(e.getKey(), e.getValue()));
        List<DayCount> days = new ArrayList<>(CHART_DAYS);
        for (int i = 0; i < CHART_DAYS; i++) {
            LocalDate day = first.plusDays(i);
            days.add(new DayCount(day, counts.getOrDefault(day, 0L)));
        }
        return days;
    }

    private List<DayCount> emptyDays(LocalDate today) {
        List<DayCount> days = new ArrayList<>(CHART_DAYS);
        for (int i = CHART_DAYS - 1; i >= 0; i--) {
            days.add(new DayCount(today.minusDays(i), 0));
        }
        return days;
    }

    private LocalDate today() {
        return LocalDate.now(clock);
    }
}
