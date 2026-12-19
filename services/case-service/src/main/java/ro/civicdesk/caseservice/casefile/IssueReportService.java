package ro.civicdesk.caseservice.casefile;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import ro.civicdesk.caseservice.audit.Actor;
import ro.civicdesk.caseservice.audit.AuditLog;
import ro.civicdesk.caseservice.common.ApiExceptions.ConflictException;
import ro.civicdesk.caseservice.common.ApiExceptions.NotFoundException;
import ro.civicdesk.caseservice.common.ApiExceptions.ValidationException;
import ro.civicdesk.caseservice.common.CurrentUser;
import ro.civicdesk.caseservice.common.FieldError;

/**
 * Duplicate public issue reports (ADR 0024). Before filing, a citizen sees the open reports of the same category
 * within {@value #RADIUS_METERS} m and can support one instead; the clerk sees how many citizens support a report
 * and the similar open reports around it. Distances are great-circle (haversine) in SQL: no GIS extension needed
 * for a city's worth of reports.
 */
@Service
public class IssueReportService {

    public static final String TYPE = "PUBLIC_ISSUE_REPORT";

    /** Two reports of the same category closer than this are probably the same problem. */
    static final int RADIUS_METERS = 30;

    private static final int MAX_RESULTS = 5;

    private static final String OPEN = "('SUBMITTED', 'PRE_CHECK', 'IN_REVIEW', 'NEEDS_INFO', 'PENDING_APPROVAL')";

    /** Open issue reports with readable coordinates, measured from :lat/:lng. */
    private static final String MEASURED = """
            WITH pins AS (
                SELECT c.id, c.registration_number, c.status, c.submitted_at, c.applicant_id,
                       c.form_data->>'category' AS category,
                       CASE WHEN jsonb_typeof(c.form_data->'location'->'lat') = 'number'
                            THEN (c.form_data->'location'->>'lat')::float8 END AS lat,
                       CASE WHEN jsonb_typeof(c.form_data->'location'->'lng') = 'number'
                            THEN (c.form_data->'location'->>'lng')::float8 END AS lng
                FROM civic_case c
                WHERE c.request_type_code = 'PUBLIC_ISSUE_REPORT' AND c.status IN %s
            ), measured AS (
                SELECT p.*, 6371000 * 2 * asin(sqrt(
                           power(sin(radians(p.lat - :lat) / 2), 2)
                           + cos(radians(:lat)) * cos(radians(p.lat)) * power(sin(radians(p.lng - :lng) / 2), 2)
                       )) AS distance
                FROM pins p
                WHERE p.lat IS NOT NULL AND p.lng IS NOT NULL
            )
            SELECT m.*,
                   (SELECT count(*) FROM issue_support s WHERE s.case_id = m.id) AS supporters,
                   EXISTS (SELECT 1 FROM issue_support s WHERE s.case_id = m.id AND s.supporter_id = :me)
                       AS supported_by_me
            FROM measured m
            WHERE m.distance <= :radius AND m.category = :category AND m.id <> :exclude
            ORDER BY m.distance
            LIMIT :limit
            """.formatted(OPEN);

    private static final UUID NONE = new UUID(0, 0);

    private final JdbcClient jdbc;
    private final AuditLog auditLog;
    private final Clock clock;

    public IssueReportService(JdbcClient jdbc, AuditLog auditLog, Clock clock) {
        this.jdbc = jdbc;
        this.auditLog = auditLog;
        this.clock = clock;
    }

    /** An open report near the citizen's point; never who filed it. */
    public record NearbyIssue(UUID id, String category, int distanceMeters, LocalDate reportedOn, long supporters,
            boolean supportedByMe, boolean mine) {
    }

    public record SupportResult(long supporters) {
    }

    public record SimilarIssue(UUID id, String registrationNumber, CaseStatus status, int distanceMeters,
            long supporters) {
    }

    /** What the clerk sees beside an issue report: its supporters and the similar open reports nearby. */
    public record StaffIssueContext(long supporters, List<SimilarIssue> nearby) {
    }

    @Transactional(readOnly = true)
    public List<NearbyIssue> nearby(CurrentUser user, double lat, double lng, String category) {
        // NaN and infinities parse as doubles too; the distance formula would fail on them in SQL.
        if (!Double.isFinite(lat) || Math.abs(lat) > 90 || !Double.isFinite(lng) || Math.abs(lng) > 180) {
            throw new ValidationException(List.of(new FieldError("location", "INVALID_LOCATION")));
        }
        return measured(lat, lng, category, NONE, user.id())
                .query((rs, row) -> new NearbyIssue(
                        rs.getObject("id", UUID.class),
                        rs.getString("category"),
                        (int) Math.round(rs.getDouble("distance")),
                        LocalDate.ofInstant(rs.getTimestamp("submitted_at").toInstant(), clock.getZone()),
                        rs.getLong("supporters"),
                        rs.getBoolean("supported_by_me"),
                        user.id().equals(rs.getString("applicant_id"))))
                .list();
    }

    /** Adds the citizen's support to an open report; supporting twice changes nothing. */
    @Transactional
    public SupportResult support(CurrentUser user, UUID caseId) {
        String applicant = jdbc.sql("SELECT applicant_id FROM civic_case WHERE id = :id AND request_type_code = '"
                        + TYPE + "' AND status IN " + OPEN)
                .param("id", caseId)
                .query(String.class)
                .optional()
                .orElseThrow(() -> new NotFoundException("Open issue report " + caseId + " not found"));
        if (applicant.equals(user.id())) {
            throw new ConflictException("OWN_REPORT", "Citizens cannot support their own report");
        }
        Instant now = clock.instant();
        int added = jdbc.sql("""
                INSERT INTO issue_support (case_id, supporter_id, supported_at) VALUES (:id, :me, :now)
                ON CONFLICT DO NOTHING
                """).param("id", caseId).param("me", user.id()).param("now", Timestamp.from(now)).update();
        if (added > 0) {
            auditLog.append(Actor.of(user), "ISSUE_SUPPORTED", "CASE", caseId.toString(), Map.of());
        }
        return new SupportResult(supporters(caseId));
    }

    /** For a case the clerk may already see (the caller checks the department). */
    @Transactional(readOnly = true)
    public StaffIssueContext staffContext(UUID caseId) {
        Map<String, Object> point = jdbc.sql("""
                SELECT request_type_code AS type, form_data->>'category' AS category,
                       CASE WHEN jsonb_typeof(form_data->'location'->'lat') = 'number'
                            THEN (form_data->'location'->>'lat')::float8 END AS lat,
                       CASE WHEN jsonb_typeof(form_data->'location'->'lng') = 'number'
                            THEN (form_data->'location'->>'lng')::float8 END AS lng
                FROM civic_case WHERE id = :id
                """).param("id", caseId).query().singleRow();
        if (!TYPE.equals(point.get("type"))) {
            return new StaffIssueContext(0, List.of());
        }
        long supporters = supporters(caseId);
        if (point.get("lat") == null || point.get("lng") == null || point.get("category") == null) {
            return new StaffIssueContext(supporters, List.of());
        }
        List<SimilarIssue> nearby = measured(((Number) point.get("lat")).doubleValue(),
                ((Number) point.get("lng")).doubleValue(), (String) point.get("category"), caseId, "")
                .query((rs, row) -> new SimilarIssue(
                        rs.getObject("id", UUID.class),
                        rs.getString("registration_number"),
                        CaseStatus.valueOf(rs.getString("status")),
                        (int) Math.round(rs.getDouble("distance")),
                        rs.getLong("supporters")))
                .list();
        return new StaffIssueContext(supporters, nearby);
    }

    private long supporters(UUID caseId) {
        return jdbc.sql("SELECT count(*) FROM issue_support WHERE case_id = :id")
                .param("id", caseId).query(Long.class).single();
    }

    private JdbcClient.StatementSpec measured(double lat, double lng, String category, UUID exclude, String me) {
        return jdbc.sql(MEASURED)
                .param("lat", lat)
                .param("lng", lng)
                .param("category", category)
                .param("exclude", exclude)
                .param("me", me)
                .param("radius", RADIUS_METERS)
                .param("limit", MAX_RESULTS);
    }
}
