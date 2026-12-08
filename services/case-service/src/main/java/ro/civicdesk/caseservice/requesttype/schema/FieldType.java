package ro.civicdesk.caseservice.requesttype.schema;

/** Widget/data types supported by the CivicDesk form schema. */
public enum FieldType {
    TEXT,
    TEXTAREA,
    NUMBER,
    DATE,
    SELECT,
    CHECKBOX,
    EMAIL,
    PHONE,
    /** An object {"lat": number, "lng": number}, picked on a map. */
    LOCATION
}
