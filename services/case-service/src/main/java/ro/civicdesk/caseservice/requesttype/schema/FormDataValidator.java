package ro.civicdesk.caseservice.requesttype.schema;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.regex.Pattern;

import org.springframework.stereotype.Component;

import ro.civicdesk.caseservice.common.FieldError;
import tools.jackson.databind.JsonNode;

/**
 * Validates the data a citizen submitted against the form schema of the request type.
 * The frontend renders the same rules, but the server never trusts the browser.
 */
@Component
public class FormDataValidator {

    private static final Pattern EMAIL = Pattern.compile("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$");
    private static final Pattern PHONE = Pattern.compile("^\\+?[0-9 ]{9,15}$");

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
            case EMAIL -> validateTextWith(field, value, EMAIL, "INVALID_EMAIL", errors);
            case PHONE -> validateTextWith(field, value, PHONE, "INVALID_PHONE", errors);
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
        }
        if (field.maxLength() != null && text.length() > field.maxLength()) {
            errors.add(new FieldError(field.name(), "TOO_LONG"));
        }
        if (field.pattern() != null && !Pattern.compile(field.pattern()).matcher(text).matches()) {
            errors.add(new FieldError(field.name(), "PATTERN"));
        }
    }

    private void validateTextWith(FormSchema.Field field, JsonNode value, Pattern format, String code,
            List<FieldError> errors) {
        if (!value.isString()) {
            errors.add(new FieldError(field.name(), "NOT_A_STRING"));
            return;
        }
        if (!format.matcher(value.asString().strip()).matches()) {
            errors.add(new FieldError(field.name(), code));
            return;
        }
        validateText(field, value, errors);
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
