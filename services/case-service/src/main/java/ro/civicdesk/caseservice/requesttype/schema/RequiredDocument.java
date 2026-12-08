package ro.civicdesk.caseservice.requesttype.schema;

import java.util.List;

import ro.civicdesk.caseservice.common.LocalizedText;

/** A document the citizen must (or may) upload for a request type. */
public record RequiredDocument(
        String code,
        LocalizedText label,
        boolean required,
        List<String> acceptedTypes,
        int maxSizeMb) {

    public RequiredDocument {
        acceptedTypes = acceptedTypes == null ? List.of() : List.copyOf(acceptedTypes);
    }
}
