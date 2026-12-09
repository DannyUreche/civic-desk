package ro.civicdesk.caseservice.requesttype;

import java.math.BigDecimal;
import java.util.List;

import ro.civicdesk.caseservice.common.LocalizedText;
import ro.civicdesk.caseservice.requesttype.schema.FormSchema;
import ro.civicdesk.caseservice.requesttype.schema.RequiredDocument;

public record RequestTypeResponse(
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
        long version) {
}
