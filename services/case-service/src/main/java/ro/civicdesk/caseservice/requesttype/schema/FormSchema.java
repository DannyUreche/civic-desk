package ro.civicdesk.caseservice.requesttype.schema;

import java.math.BigDecimal;
import java.util.List;

import ro.civicdesk.caseservice.common.LocalizedText;

/** The form of a request type: an ordered list of fields (see ADR 0004). */
public record FormSchema(List<Field> fields) {

    public FormSchema {
        fields = fields == null ? List.of() : List.copyOf(fields);
    }

    public record Field(
            String name,
            FieldType type,
            LocalizedText label,
            LocalizedText help,
            boolean required,
            Integer minLength,
            Integer maxLength,
            String pattern,
            BigDecimal min,
            BigDecimal max,
            List<Option> options) {

        public Field {
            options = options == null ? List.of() : List.copyOf(options);
        }
    }

    public record Option(String value, LocalizedText label) {
    }
}
