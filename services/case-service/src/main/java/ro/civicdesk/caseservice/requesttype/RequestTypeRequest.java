package ro.civicdesk.caseservice.requesttype;

import java.math.BigDecimal;
import java.util.List;

import ro.civicdesk.caseservice.common.LocalizedText;
import ro.civicdesk.caseservice.requesttype.schema.FormSchema;
import ro.civicdesk.caseservice.requesttype.schema.RequiredDocument;

/**
 * Body of the admin create/update endpoints. {@code version} must match the stored version on
 * update (optimistic locking: two admins cannot silently overwrite each other).
 * {@code requiresApproval} adds the head-of-department approval step to the workflow (ADR 0008).
 */
public record RequestTypeRequest(
        String code,
        LocalizedText name,
        LocalizedText description,
        String department,
        int slaDays,
        BigDecimal fee,
        String processKey,
        boolean requiresApproval,
        FormSchema formSchema,
        List<RequiredDocument> requiredDocuments,
        boolean active,
        Long version) {
}
