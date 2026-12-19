package ro.civicdesk.caseservice.requesttype.schema;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertTimeoutPreemptively;

import java.math.BigDecimal;
import java.time.Duration;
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
    void anOverlongEmailIsRejectedBeforeTheSlowFormatCheck() {
        FormSchema schema = new FormSchema(List.of(field("email", FieldType.EMAIL, true)));
        // A near-miss for the e-mail pattern: its time grows with the square of the length.
        String nearMiss = "a@" + ".".repeat(50_000) + " x";

        List<FieldError> errors = assertTimeoutPreemptively(Duration.ofSeconds(2),
                () -> validate(schema, "{\"email\": \"" + nearMiss + "\"}"));

        assertThat(errors).containsExactly(new FieldError("email", "TOO_LONG"));
        String longest = "a".repeat(FormDataValidator.MAX_EMAIL_LENGTH - "@example.ro".length()) + "@example.ro";
        assertThat(validate(schema, "{\"email\": \"" + longest + "\"}")).isEmpty();
        assertThat(validate(schema, "{\"email\": \"a" + longest + "\"}"))
                .containsExactly(new FieldError("email", "TOO_LONG"));
    }

    @Test
    void aBacktrackingPatternGivesUpInsteadOfHoldingTheThread() {
        FormSchema schema = new FormSchema(List.of(
                new FormSchema.Field("code", FieldType.TEXT, LABEL, null, true, null, null, "(a+)+b", null, null, null)));

        List<FieldError> errors = assertTimeoutPreemptively(Duration.ofSeconds(5),
                () -> validate(schema, "{\"code\": \"" + "a".repeat(40) + "c\"}"));

        assertThat(errors).containsExactly(new FieldError("code", "PATTERN"));
        assertThat(validate(schema, "{\"code\": \"aaab\"}")).isEmpty();
    }

    @Test
    void lengthLimitsAreCheckedBeforeThePattern() {
        FormSchema schema = new FormSchema(List.of(
                new FormSchema.Field("code", FieldType.TEXT, LABEL, null, true, 2, 10, "(a+)+b", null, null, null)));

        assertThat(validate(schema, "{\"code\": \"" + "a".repeat(5_000) + "\"}"))
                .containsExactly(new FieldError("code", "TOO_LONG"));
        assertThat(validate(schema, "{\"code\": \"a\"}"))
                .containsExactly(new FieldError("code", "TOO_SHORT"));
    }

    @Test
    void rejectsNonObjectPayload() {
        assertThat(validate(new FormSchema(List.of()), "[1,2]"))
                .containsExactly(new FieldError("formData", "NOT_AN_OBJECT"));
    }
}
