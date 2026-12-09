package ro.civicdesk.caseservice.casefile;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

import ro.civicdesk.caseservice.casefile.CaseDtos.TimelineEntry;
import ro.civicdesk.caseservice.common.LocalizedText;
import tools.jackson.databind.JsonNode;

/** Request and response bodies of the back-office API (clerks and heads of department). */
public final class BackOfficeDtos {

    private BackOfficeDtos() {
    }

    /** Which list to show: work to pick up, my own work, decisions to approve, or everything. */
    public enum Scope {
        UNASSIGNED,
        MINE,
        APPROVALS,
        ALL
    }

    /** What the current user may do now; the UI shows only these buttons, the API enforces them anyway. */
    public enum Action {
        CLAIM,
        RELEASE,
        REQUEST_INFO,
        DECIDE,
        CONFIRM,
        RETURN
    }

    public record QueueItem(
            UUID id,
            String registrationNumber,
            String requestTypeCode,
            LocalizedText requestTypeName,
            String department,
            CaseStatus status,
            String applicantName,
            Instant submittedAt,
            Instant slaDueAt,
            SlaState slaState,
            String assigneeName) {
    }

    public record CaseView(
            UUID id,
            String registrationNumber,
            String requestTypeCode,
            LocalizedText requestTypeName,
            String department,
            CaseStatus status,
            String applicantName,
            String applicantEmail,
            JsonNode formData,
            BigDecimal feeAmount,
            String paymentReference,
            Instant paidAt,
            Instant submittedAt,
            Instant slaDueAt,
            SlaState slaState,
            boolean requiresApproval,
            String assigneeName,
            String proposedByName,
            CaseFile.Decision proposedDecision,
            String decisionReason,
            List<TimelineEntry> timeline,
            List<Action> allowedActions,
            long version) {
    }

    public record MessageRequest(String message) {
    }

    public record DecisionRequest(CaseFile.Decision decision, String reason) {
    }

    /** CONFIRM the proposal, or RETURN it to the clerk with a comment. */
    public record ApprovalRequest(ApprovalDecision decision, String comment) {
    }

    public enum ApprovalDecision {
        CONFIRM,
        RETURN
    }
}
