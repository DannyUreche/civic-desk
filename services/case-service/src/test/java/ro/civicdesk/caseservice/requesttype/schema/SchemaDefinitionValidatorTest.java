package ro.civicdesk.caseservice.requesttype.schema;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;

import org.junit.jupiter.api.Test;

import ro.civicdesk.caseservice.common.FieldError;
import ro.civicdesk.caseservice.common.LocalizedText;

class SchemaDefinitionValidatorTest {

    private static final LocalizedText LABEL = new LocalizedText("Etichetă", "Label");
    private final SchemaDefinitionValidator validator = new SchemaDefinitionValidator();

    @Test
    void acceptsAValidDefinition() {
        FormSchema schema = new FormSchema(List.of(
                new FormSchema.Field("address", FieldType.TEXT, LABEL, null, true, 1, 200, "^.+$", null, null, null)));
        List<RequiredDocument> documents = List.of(
                new RequiredDocument("ID_CARD", LABEL, true, List.of("application/pdf"), 10));

        assertThat(validator.validate(schema, documents)).isEmpty();
    }

    @Test
    void reportsMistakesAnAdminCanMake() {
        FormSchema schema = new FormSchema(List.of(
                new FormSchema.Field("Bad Name", FieldType.TEXT, LABEL, null, true, null, null, "[unclosed", null, null, null),
                new FormSchema.Field("purpose", FieldType.SELECT, new LocalizedText("Scop", ""), null, true,
                        null, null, null, null, null, List.of()),
                new FormSchema.Field("purpose", FieldType.TEXT, LABEL, null, false, 10, 5, null, null, null, null)));
        List<RequiredDocument> documents = List.of(
                new RequiredDocument("id card", LABEL, true, List.of("application/x-msdownload"), 100));

        assertThat(validator.validate(schema, documents)).containsExactlyInAnyOrder(
                new FieldError("formSchema.fields[0].name", "INVALID_NAME"),
                new FieldError("formSchema.fields[0].pattern", "INVALID_PATTERN"),
                new FieldError("formSchema.fields[1].label", "MISSING_TRANSLATION"),
                new FieldError("formSchema.fields[1].options", "REQUIRED"),
                new FieldError("formSchema.fields[2].name", "DUPLICATE"),
                new FieldError("formSchema.fields[2].minLength", "MIN_GREATER_THAN_MAX"),
                new FieldError("requiredDocuments[0].code", "INVALID_CODE"),
                new FieldError("requiredDocuments[0].acceptedTypes", "UNSUPPORTED_TYPE"),
                new FieldError("requiredDocuments[0].maxSizeMb", "OUT_OF_RANGE"));
    }

    @Test
    void requiresAtLeastOneField() {
        assertThat(validator.validate(new FormSchema(List.of()), List.of()))
                .containsExactly(new FieldError("formSchema.fields", "REQUIRED"));
    }
}
