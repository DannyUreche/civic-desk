-- Request types are data, not code (see docs/adr/0004-request-types-as-data.md).
CREATE TABLE request_type (
    code               VARCHAR(64)   PRIMARY KEY,
    name_ro            VARCHAR(200)  NOT NULL,
    name_en            VARCHAR(200)  NOT NULL,
    description_ro     TEXT          NOT NULL DEFAULT '',
    description_en     TEXT          NOT NULL DEFAULT '',
    department         VARCHAR(64)   NOT NULL,
    sla_days           INTEGER       NOT NULL CHECK (sla_days > 0),
    fee_amount         NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (fee_amount >= 0),
    process_key        VARCHAR(100)  NOT NULL,
    form_schema        JSONB         NOT NULL,
    required_documents JSONB         NOT NULL DEFAULT '[]'::jsonb,
    active             BOOLEAN       NOT NULL DEFAULT TRUE,
    created_at         TIMESTAMPTZ   NOT NULL DEFAULT now(),
    updated_at         TIMESTAMPTZ   NOT NULL DEFAULT now(),
    version            BIGINT        NOT NULL DEFAULT 0,
    CONSTRAINT request_type_code_format CHECK (code ~ '^[A-Z][A-Z0-9_]{2,63}$')
);
