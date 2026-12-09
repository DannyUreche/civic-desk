package ro.civicdesk.caseservice.document;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/** What case-service needs from document-service. Calls are made with the user's own token. */
public interface DocumentClient {

    List<DocumentInfo> listForCase(UUID caseId, String accessToken);

    /** After submission the citizen can no longer delete the case's documents. */
    void lockCase(UUID caseId, String accessToken);

    record DocumentInfo(
            UUID id,
            UUID caseId,
            String documentType,
            String fileName,
            String contentType,
            long sizeBytes,
            boolean locked,
            Instant uploadedAt) {
    }
}
