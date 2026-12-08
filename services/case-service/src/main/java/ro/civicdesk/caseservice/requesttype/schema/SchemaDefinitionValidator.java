package ro.civicdesk.caseservice.requesttype.schema;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.regex.Pattern;
import java.util.regex.PatternSyntaxException;

import org.springframework.stereotype.Component;

import ro.civicdesk.caseservice.common.FieldError;

/**
 * Checks that a form schema and document list written by an admin are usable, before they are saved.
 * Error fields are paths such as {@code formSchema.fields[2].options}.
 */
@Component
public class SchemaDefinitionValidator {

    static final Set<String> ALLOWED_DOCUMENT_TYPES = Set.of("application/pdf", "image/jpeg", "image/png");
    private static final Pattern FIELD_NAME = Pattern.compile("^[a-z][a-zA-Z0-9]{0,49}$");
    private static final Pattern DOCUMENT_CODE = Pattern.compile("^[A-Z][A-Z0-9_]{1,49}$");
    private static final int MAX_FIELDS = 50;
    private static final int MAX_DOCUMENT_SIZE_MB = 25;

    public List<FieldError> validate(FormSchema schema, List<RequiredDocument> documents) {
        List<FieldError> errors = new ArrayList<>();
        validateFields(schema, errors);
        validateDocuments(documents, errors);
        return errors;
    }

    private void validateFields(FormSchema schema, List<FieldError> errors) {
        if (schema == null || schema.fields().isEmpty()) {
            errors.add(new FieldError("formSchema.fields", "REQUIRED"));
            return;
        }
        if (schema.fields().size() > MAX_FIELDS) {
            errors.add(new FieldError("formSchema.fields", "TOO_MANY"));
        }
        Set<String> names = new HashSet<>();
        for (int i = 0; i < schema.fields().size(); i++) {
            FormSchema.Field field = schema.fields().get(i);
            String path = "formSchema.fields[" + i + "]";
            if (field == null) {
                errors.add(new FieldError(path, "REQUIRED"));
                continue;
            }
            if (field.name() == null || !FIELD_NAME.matcher(field.name()).matches()) {
                errors.add(new FieldError(path + ".name", "INVALID_NAME"));
            } else if (!names.add(field.name())) {
                errors.add(new FieldError(path + ".name", "DUPLICATE"));
            }
            if (field.type() == null) {
                errors.add(new FieldError(path + ".type", "REQUIRED"));
            }
            if (field.label() == null || !field.label().isComplete()) {
                errors.add(new FieldError(path + ".label", "MISSING_TRANSLATION"));
            }
            if (field.type() == FieldType.SELECT) {
                validateOptions(field, path, errors);
            }
            if (field.pattern() != null) {
                try {
                    Pattern.compile(field.pattern());
                } catch (PatternSyntaxException ex) {
                    errors.add(new FieldError(path + ".pattern", "INVALID_PATTERN"));
                }
            }
            if (field.minLength() != null && field.maxLength() != null && field.minLength() > field.maxLength()) {
                errors.add(new FieldError(path + ".minLength", "MIN_GREATER_THAN_MAX"));
            }
            if (field.min() != null && field.max() != null && field.min().compareTo(field.max()) > 0) {
                errors.add(new FieldError(path + ".min", "MIN_GREATER_THAN_MAX"));
            }
        }
    }

    private void validateOptions(FormSchema.Field field, String path, List<FieldError> errors) {
        if (field.options().isEmpty()) {
            errors.add(new FieldError(path + ".options", "REQUIRED"));
            return;
        }
        Set<String> values = new HashSet<>();
        for (int j = 0; j < field.options().size(); j++) {
            FormSchema.Option option = field.options().get(j);
            String optionPath = path + ".options[" + j + "]";
            if (option == null || option.value() == null || option.value().isBlank()) {
                errors.add(new FieldError(optionPath + ".value", "REQUIRED"));
                continue;
            }
            if (!values.add(option.value())) {
                errors.add(new FieldError(optionPath + ".value", "DUPLICATE"));
            }
            if (option.label() == null || !option.label().isComplete()) {
                errors.add(new FieldError(optionPath + ".label", "MISSING_TRANSLATION"));
            }
        }
    }

    private void validateDocuments(List<RequiredDocument> documents, List<FieldError> errors) {
        if (documents == null) {
            return;
        }
        Set<String> codes = new HashSet<>();
        for (int i = 0; i < documents.size(); i++) {
            RequiredDocument doc = documents.get(i);
            String path = "requiredDocuments[" + i + "]";
            if (doc == null) {
                errors.add(new FieldError(path, "REQUIRED"));
                continue;
            }
            if (doc.code() == null || !DOCUMENT_CODE.matcher(doc.code()).matches()) {
                errors.add(new FieldError(path + ".code", "INVALID_CODE"));
            } else if (!codes.add(doc.code())) {
                errors.add(new FieldError(path + ".code", "DUPLICATE"));
            }
            if (doc.label() == null || !doc.label().isComplete()) {
                errors.add(new FieldError(path + ".label", "MISSING_TRANSLATION"));
            }
            if (doc.acceptedTypes().isEmpty() || !ALLOWED_DOCUMENT_TYPES.containsAll(doc.acceptedTypes())) {
                errors.add(new FieldError(path + ".acceptedTypes", "UNSUPPORTED_TYPE"));
            }
            if (doc.maxSizeMb() < 1 || doc.maxSizeMb() > MAX_DOCUMENT_SIZE_MB) {
                errors.add(new FieldError(path + ".maxSizeMb", "OUT_OF_RANGE"));
            }
        }
    }
}
