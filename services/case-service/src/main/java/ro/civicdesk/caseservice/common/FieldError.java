package ro.civicdesk.caseservice.common;

/**
 * A validation problem on one field. {@code code} is a stable machine-readable value
 * (e.g. REQUIRED, PATTERN) that the frontend translates into a message.
 */
public record FieldError(String field, String code) {
}
