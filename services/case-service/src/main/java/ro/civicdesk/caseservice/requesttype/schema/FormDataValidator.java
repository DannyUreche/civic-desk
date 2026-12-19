package ro.civicdesk.caseservice.requesttype.schema;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Pattern;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import ro.civicdesk.caseservice.common.FieldError;
import tools.jackson.databind.JsonNode;

/**
 * Validates the data a citizen submitted against the form schema of the request type.
 * The frontend renders the same rules, but the server never trusts the browser.
 */
@Component
public class FormDataValidator {

    private static final Logger log = LoggerFactory.getLogger(FormDataValidator.class);

    private static final Pattern EMAIL = Pattern.compile("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$");
    private static final Pattern PHONE = Pattern.compile("^\\+?[0-9 ]{9,15}$");
    /**
     * Longest address SMTP allows (RFC 5321). Checked before {@link #EMAIL}, whose time grows with the
     * square of the length on near-misses: a 50 000-character value took seconds.
     */
    static final int MAX_EMAIL_LENGTH = 254;
    private static final int MAX_PHONE_LENGTH = 32;
    /**
     * Characters an administrator's pattern may read in one value. A pattern with catastrophic
     * backtracking stops here (the value fails with PATTERN) instead of holding a request thread.
     */
    static final int PATTERN_READ_BUDGET = 1_000_000;
    private static final int MAX_CACHED_PATTERNS = 500;

    private final Map<String, Pattern> patterns = new ConcurrentHashMap<>();

    public List<FieldError> validate(FormSchema schema, JsonNode data) {
        List<FieldError> errors = new ArrayList<>();
        if (data == null || !data.isObject()) {
            errors.add(new FieldError("formData", "NOT_AN_OBJECT"));
            return errors;
        }

        Set<String> known = new HashSet<>();
        for (FormSchema.Field field : schema.fields()) {
            known.add(field.name());
            validateField(field, data.get(field.name()), errors);
        }
        for (String name : data.propertyNames()) {
            if (!known.contains(name)) {
                errors.add(new FieldError(name, "UNKNOWN_FIELD"));
            }
        }
        return errors;
    }

    private void validateField(FormSchema.Field field, JsonNode value, List<FieldError> errors) {
        String name = field.name();
        if (isEmpty(value, field.type())) {
            if (field.required()) {
                errors.add(new FieldError(name, "REQUIRED"));
            }
            return;
        }
        switch (field.type()) {
            case TEXT, TEXTAREA -> validateText(field, value, errors);
            case EMAIL -> validateTextWith(field, value, EMAIL, MAX_EMAIL_LENGTH, "INVALID_EMAIL", errors);
            case PHONE -> validateTextWith(field, value, PHONE, MAX_PHONE_LENGTH, "INVALID_PHONE", errors);
            case NUMBER -> validateNumber(field, value, errors);
            case DATE -> validateDate(field, value, errors);
            case SELECT -> validateSelect(field, value, errors);
            case CHECKBOX -> {
                if (!value.isBoolean()) {
                    errors.add(new FieldError(name, "NOT_A_BOOLEAN"));
                }
            }
            case LOCATION -> validateLocation(field, value, errors);
        }
    }

    /** Missing, null, blank text and an unchecked checkbox all count as "no answer". */
    private static boolean isEmpty(JsonNode value, FieldType type) {
        if (value == null || value.isNull()) {
            return true;
        }
        if (value.isString()) {
            return value.asString().isBlank();
        }
        return type == FieldType.CHECKBOX && value.isBoolean() && !value.booleanValue();
    }

    private void validateText(FormSchema.Field field, JsonNode value, List<FieldError> errors) {
        if (!value.isString()) {
            errors.add(new FieldError(field.name(), "NOT_A_STRING"));
            return;
        }
        String text = value.asString().strip();
        if (field.minLength() != null && text.length() < field.minLength()) {
            errors.add(new FieldError(field.name(), "TOO_SHORT"));
            return;
        }
        if (field.maxLength() != null && text.length() > field.maxLength()) {
            errors.add(new FieldError(field.name(), "TOO_LONG"));
            return;
        }
        if (field.pattern() != null && !matchesWithinBudget(field, text)) {
            errors.add(new FieldError(field.name(), "PATTERN"));
        }
    }

    private void validateTextWith(FormSchema.Field field, JsonNode value, Pattern format, int maxLength, String code,
            List<FieldError> errors) {
        if (!value.isString()) {
            errors.add(new FieldError(field.name(), "NOT_A_STRING"));
            return;
        }
        String text = value.asString().strip();
        if (text.length() > maxLength) {
            errors.add(new FieldError(field.name(), "TOO_LONG"));
            return;
        }
        if (!format.matcher(text).matches()) {
            errors.add(new FieldError(field.name(), code));
            return;
        }
        validateText(field, value, errors);
    }

    private boolean matchesWithinBudget(FormSchema.Field field, String text) {
        if (patterns.size() > MAX_CACHED_PATTERNS) {
            patterns.clear();
        }
        Pattern pattern = patterns.computeIfAbsent(field.pattern(), Pattern::compile);
        try {
            return pattern.matcher(new BudgetedText(text, new int[] {PATTERN_READ_BUDGET})).matches();
        } catch (BudgetExceeded e) {
            log.warn("Pattern of form field '{}' gave up after {} character reads: it backtracks too much",
                    field.name(), PATTERN_READ_BUDGET);
            return false;
        }
    }

    /** The text as the regex engine sees it, counting every character read against a shared budget. */
    private record BudgetedText(String text, int[] budget) implements CharSequence {

        @Override
        public char charAt(int index) {
            if (--budget[0] < 0) {
                throw new BudgetExceeded();
            }
            return text.charAt(index);
        }

        @Override
        public int length() {
            return text.length();
        }

        @Override
        public CharSequence subSequence(int start, int end) {
            return new BudgetedText(text.substring(start, end), budget);
        }

        @Override
        public String toString() {
            return text;
        }
    }

    private static final class BudgetExceeded extends RuntimeException {
        BudgetExceeded() {
            super(null, null, false, false);
        }
    }

    private void validateNumber(FormSchema.Field field, JsonNode value, List<FieldError> errors) {
        if (!value.isNumber()) {
            errors.add(new FieldError(field.name(), "NOT_A_NUMBER"));
            return;
        }
        BigDecimal number = value.decimalValue();
        if ((field.min() != null && number.compareTo(field.min()) < 0)
                || (field.max() != null && number.compareTo(field.max()) > 0)) {
            errors.add(new FieldError(field.name(), "OUT_OF_RANGE"));
        }
    }

    private void validateDate(FormSchema.Field field, JsonNode value, List<FieldError> errors) {
        if (!value.isString()) {
            errors.add(new FieldError(field.name(), "INVALID_DATE"));
            return;
        }
        try {
            LocalDate.parse(value.asString());
        } catch (DateTimeParseException ex) {
            errors.add(new FieldError(field.name(), "INVALID_DATE"));
        }
    }

    private void validateSelect(FormSchema.Field field, JsonNode value, List<FieldError> errors) {
        boolean valid = value.isString()
                && field.options().stream().anyMatch(o -> o.value().equals(value.asString()));
        if (!valid) {
            errors.add(new FieldError(field.name(), "INVALID_OPTION"));
        }
    }

    private void validateLocation(FormSchema.Field field, JsonNode value, List<FieldError> errors) {
        JsonNode lat = value.get("lat");
        JsonNode lng = value.get("lng");
        boolean valid = value.isObject()
                && lat != null && lat.isNumber() && Math.abs(lat.doubleValue()) <= 90
                && lng != null && lng.isNumber() && Math.abs(lng.doubleValue()) <= 180;
        if (!valid) {
            errors.add(new FieldError(field.name(), "INVALID_LOCATION"));
        }
    }
}
