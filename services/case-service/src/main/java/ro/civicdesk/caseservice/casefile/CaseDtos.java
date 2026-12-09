package ro.civicdesk.caseservice.casefile;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

import ro.civicdesk.caseservice.common.LocalizedText;
import tools.jackson.databind.JsonNode;

/** Request and response bodies of the case API. */
public final class CaseDtos {

    private CaseDtos() {
    }

    public record CreateCaseRequest(String requestTypeCode, JsonNode formData) {
    }

    public record UpdateFormDataRequest(JsonNode formData) {
    }

    /** Simulated payment: no card data ever reaches CivicDesk (see the payment step in the UI). */
    public record PaymentRequest(boolean simulateDecline) {
    }

    public record CaseSummary(
            UUID id,
            String registrationNumber,
            String requestTypeCode,
            LocalizedText requestTypeName,
            CaseStatus status,
            Instant createdAt,
            Instant submittedAt,
            Instant slaDueAt) {
    }

    public record CaseDetail(
            UUID id,
            String registrationNumber,
            String requestTypeCode,
            LocalizedText requestTypeName,
            String department,
            CaseStatus status,
            JsonNode formData,
            BigDecimal feeAmount,
            String paymentReference,
            Instant paidAt,
            Instant createdAt,
            Instant submittedAt,
            Instant slaDueAt,
            /** Shown to the citizen only when the case was rejected. */
            String decisionReason,
            List<TimelineEntry> timeline,
            long version) {
    }

    /** The citizen's answer to a NEEDS_INFO request; formData replaces the form when present. */
    public record InfoResponseRequest(String message, JsonNode formData) {
    }

    public record TimelineEntry(
            CaseEvent.Type type,
            boolean visibleToApplicant,
            CaseStatus fromStatus,
            CaseStatus toStatus,
            String actorName,
            String message,
            Instant createdAt) {
    }

    /** The access code is returned only here, once. Only its hash is stored. */
    public record SubmitResponse(UUID id, String registrationNumber, String accessCode, Instant slaDueAt) {
    }

    public record PageResponse<T>(List<T> items, int page, int size, long totalItems, int totalPages) {
    }
}
