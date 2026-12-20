package ro.civicdesk.caseservice.casefile;

import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import ro.civicdesk.caseservice.appointment.AppointmentService;
import ro.civicdesk.caseservice.appointment.AppointmentService.Appointment;
import ro.civicdesk.caseservice.audit.Actor;
import ro.civicdesk.caseservice.audit.AuditLog;
import ro.civicdesk.caseservice.casefile.CaseDtos.CaseDetail;
import ro.civicdesk.caseservice.common.ApiExceptions.ConflictException;
import ro.civicdesk.caseservice.common.CurrentUser;
import ro.civicdesk.caseservice.outbox.OutboxWriter;

/**
 * A citizen's rights over their data (GDPR, ADR 0023): a copy of everything CivicDesk holds about them, and
 * erasure of what the city hall is not obliged to keep. Submitted requests are public records (archives law,
 * GDPR art. 17(3)(b)): they stay; drafts never reached the city hall and are deleted.
 */
@Service
public class AccountDataService {

    /** Accounts the city hall manages itself; they are closed by an administrator, not by their user. */
    private static final Set<String> STAFF_ROLES = Set.of("CLERK", "HEAD_OF_DEPARTMENT", "ADMIN");

    private final CaseService cases;
    private final AppointmentService appointments;
    private final JdbcClient jdbc;
    private final AuditLog auditLog;
    private final OutboxWriter outbox;
    private final Clock clock;
    private final boolean erasureEnabled;

    public AccountDataService(CaseService cases, AppointmentService appointments, JdbcClient jdbc, AuditLog auditLog, OutboxWriter outbox, Clock clock,
            @Value("${civicdesk.account-erasure.enabled:true}") boolean erasureEnabled) {
        this.cases = cases;
        this.appointments = appointments;
        this.jdbc = jdbc;
        this.auditLog = auditLog;
        this.outbox = outbox;
        this.clock = clock;
        this.erasureEnabled = erasureEnabled;
    }

    public record Account(String id, String username, String fullName, String email, Set<String> roles) {
    }

    /** A report the citizen supported instead of filing a duplicate (ADR 0024); the report itself is not theirs. */
    public record SupportedIssue(UUID caseId, Instant supportedAt) {
    }

    public record CaseExport(Instant exportedAt, Account account, List<CaseDetail> cases,
            List<SupportedIssue> supportedIssues, List<Appointment> appointments) {
    }

    public record ErasureResult(int draftsDeleted, int requestsKept) {
    }

    /** Every request of the citizen as they see it in the app: form, payment, citizen-visible timeline. */
    @Transactional(readOnly = true)
    public CaseExport export(CurrentUser user) {
        List<CaseDetail> details = ownCaseIds(user).stream().map(id -> cases.getMine(user, id)).toList();
        return new CaseExport(clock.instant(),
                new Account(user.id(), user.username(), user.fullName(), user.email(), user.roles()), details,
                jdbc.sql("SELECT case_id, supported_at FROM issue_support WHERE supporter_id = :me ORDER BY supported_at")
                        .param("me", user.id())
                        .query((rs, row) -> new SupportedIssue(rs.getObject("case_id", UUID.class),
                                rs.getTimestamp("supported_at").toInstant()))
                        .list(),
                appointments.mine(user));
    }

    /**
     * Deletes the citizen's drafts, appointments and support of other reports, and announces {@code account.erased}, so document-service and
     * notification-service delete what they hold. The Keycloak account is deleted afterwards by its user.
     */
    @Transactional
    public ErasureResult erase(CurrentUser user) {
        if (!erasureEnabled) {
            throw new ConflictException("ERASURE_DISABLED", "Account erasure is disabled on this installation");
        }
        if (user.roles().stream().anyMatch(STAFF_ROLES::contains)) {
            throw new ConflictException("STAFF_ACCOUNT", "Staff accounts are closed by an administrator");
        }
        jdbc.sql("DELETE FROM issue_support WHERE supporter_id = :me").param("me", user.id()).update();
        appointments.eraseAll(user);
        jdbc.sql("""
                DELETE FROM case_event WHERE case_id IN
                    (SELECT id FROM civic_case WHERE applicant_id = :me AND status = 'DRAFT')
                """).param("me", user.id()).update();
        // The events of a draft carry the applicant's name and e-mail address: they go with the draft.
        jdbc.sql("""
                DELETE FROM outbox_event WHERE aggregate_type = 'CASE' AND aggregate_id IN
                    (SELECT CAST(id AS text) FROM civic_case WHERE applicant_id = :me AND status = 'DRAFT')
                """).param("me", user.id()).update();
        int deleted = jdbc.sql("DELETE FROM civic_case WHERE applicant_id = :me AND status = 'DRAFT'")
                .param("me", user.id()).update();
        int kept = ownCaseIds(user).size();

        Map<String, Object> details = Map.of("draftsDeleted", deleted, "requestsKept", kept);
        auditLog.append(Actor.of(user), "ACCOUNT_ERASED", "ACCOUNT", user.id(), details);
        outbox.append("ACCOUNT", user.id(), "ACCOUNT_ERASED", Map.of("userId", user.id()));
        return new ErasureResult(deleted, kept);
    }

    private List<UUID> ownCaseIds(CurrentUser user) {
        return jdbc.sql("SELECT id FROM civic_case WHERE applicant_id = :me ORDER BY created_at")
                .param("me", user.id())
                .query(UUID.class)
                .list();
    }
}
