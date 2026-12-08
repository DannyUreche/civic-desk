package ro.civicdesk.caseservice.requesttype.schema;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.util.List;

import org.junit.jupiter.api.Test;

import ro.civicdesk.caseservice.common.FieldError;
import ro.civicdesk.caseservice.common.LocalizedText;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

class FormDataValidatorTest {

    private static final LocalizedText LABEL = new LocalizedText("Etichetă", "Label");
    private final FormDataValidator validator = new FormDataValidator();
    private final JsonMapper json = JsonMapper.builder().build();

    private static FormSchema.Field field(String name, FieldType type, boolean required) {
        return new FormSchema.Field(name, type, LABEL, null, required, null, null, null, null, null, null);
    }

    private List<FieldError> validate(FormSchema schema, String data) {
        JsonNode node = json.readTree(data);
        return validator.validate(schema, node);
    }

    @Test
    void acceptsValidData() {
        FormSchema schema = new FormSchema(List.of(
                new FormSchema.Field("cnp", FieldType.TEXT, LABEL, null, true, null, null, "^[1-9][0-9]{12}$", null, null, null),
                new FormSchema.Field("surface", FieldType.NUMBER, LABEL, null, true, null, null, null,
                        BigDecimal.ONE, BigDecimal.valueOf(1000), null),
                new FormSchema.Field("purpose", FieldType.SELECT, LABEL, null, true, null, null, null, null, null,
                        List.of(new FormSchema.Option("BANK", LABEL))),
                field("location", FieldType.LOCATION, true),
                field("when", FieldType.DATE, false),
                field("agree", FieldType.CHECKBOX, true)));

        assertThat(validate(schema, """
                {"cnp": "1960101123456", "surface": 250, "purpose": "BANK",
                 "location": {"lat": 47.65, "lng": 26.25}, "when": "2026-12-01", "agree": true}
                """)).isEmpty();
    }

    @Test
    void reportsMissingRequiredFieldsIncludingBlankTextAndUncheckedBox() {
        FormSchema schema = new FormSchema(List.of(
                field("address", FieldType.TEXT, true),
                field("agree", FieldType.CHECKBOX, true),
                field("note", FieldType.TEXTAREA, false)));

        assertThat(validate(schema, """
                {"address": "   ", "agree": false}
                """)).containsExactlyInAnyOrder(
                        new FieldError("address", "REQUIRED"),
                        new FieldError("agree", "REQUIRED"));
    }

    @Test
    void reportsEachKindOfInvalidValue() {
        FormSchema schema = new FormSchema(List.of(
                new FormSchema.Field("cnp", FieldType.TEXT, LABEL, null, true, null, null, "^[1-9][0-9]{12}$", null, null, null),
                new FormSchema.Field("description", FieldType.TEXTAREA, LABEL, null, true, 20, 100, null, null, null, null),
                new FormSchema.Field("surface", FieldType.NUMBER, LABEL, null, true, null, null, null,
                        BigDecimal.ONE, BigDecimal.TEN, null),
                new FormSchema.Field("purpose", FieldType.SELECT, LABEL, null, true, null, null, null, null, null,
                        List.of(new FormSchema.Option("BANK", LABEL))),
                field("email", FieldType.EMAIL, true),
                field("when", FieldType.DATE, true),
                field("location", FieldType.LOCATION, true)));

        assertThat(validate(schema, """
                {"cnp": "123", "description": "too short", "surface": 11, "purpose": "HACK",
                 "email": "not-an-email", "when": "2026-13-45", "location": {"lat": 120, "lng": 26},
                 "injected": "x"}
                """)).containsExactlyInAnyOrder(
                        new FieldError("cnp", "PATTERN"),
                        new FieldError("description", "TOO_SHORT"),
                        new FieldError("surface", "OUT_OF_RANGE"),
                        new FieldError("purpose", "INVALID_OPTION"),
                        new FieldError("email", "INVALID_EMAIL"),
                        new FieldError("when", "INVALID_DATE"),
                        new FieldError("location", "INVALID_LOCATION"),
                        new FieldError("injected", "UNKNOWN_FIELD"));
    }

    @Test
    void rejectsWrongJsonTypes() {
        FormSchema schema = new FormSchema(List.of(
                field("name", FieldType.TEXT, true),
                field("count", FieldType.NUMBER, true)));

        assertThat(validate(schema, """
                {"name": 42, "count": "7"}
                """)).containsExactlyInAnyOrder(
                        new FieldError("name", "NOT_A_STRING"),
                        new FieldError("count", "NOT_A_NUMBER"));
    }

    @Test
    void rejectsNonObjectPayload() {
        assertThat(validate(new FormSchema(List.of()), "[1,2]"))
                .containsExactly(new FieldError("formData", "NOT_AN_OBJECT"));
    }
}
