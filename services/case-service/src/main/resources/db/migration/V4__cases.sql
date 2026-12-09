-- Cases ("dosare") submitted by citizens, their timeline, and the registration number counter.
-- The table is called civic_case because CASE is a reserved word in SQL.

CREATE TABLE civic_case (
    id                  UUID          PRIMARY KEY,
    registration_number VARCHAR(20)   UNIQUE,
    request_type_code   VARCHAR(64)   NOT NULL REFERENCES request_type (code),
    department          VARCHAR(64)   NOT NULL,
    status              VARCHAR(32)   NOT NULL,
    applicant_id        VARCHAR(64)   NOT NULL,
    applicant_name      VARCHAR(200)  NOT NULL,
    applicant_email     VARCHAR(200),
    form_data           JSONB         NOT NULL DEFAULT '{}'::jsonb,
    fee_amount          NUMERIC(10,2) NOT NULL DEFAULT 0,
    payment_reference   VARCHAR(40),
    paid_at             TIMESTAMPTZ,
    access_code_hash    VARCHAR(100),
    sla_due_at          TIMESTAMPTZ,
    created_at          TIMESTAMPTZ   NOT NULL,
    submitted_at        TIMESTAMPTZ,
    updated_at          TIMESTAMPTZ   NOT NULL,
    version             BIGINT        NOT NULL DEFAULT 0,
    CONSTRAINT civic_case_submitted_has_number
        CHECK (status = 'DRAFT' OR (registration_number IS NOT NULL AND submitted_at IS NOT NULL))
);

CREATE INDEX civic_case_applicant_idx ON civic_case (applicant_id, created_at DESC);
CREATE INDEX civic_case_queue_idx ON civic_case (department, status, sla_due_at);

-- Timeline of a case. Rows are only ever inserted (an audit trail is formalised in phase 3).
CREATE TABLE case_event (
    id          BIGSERIAL     PRIMARY KEY,
    case_id     UUID          NOT NULL REFERENCES civic_case (id),
    event_type  VARCHAR(40)   NOT NULL,
    from_status VARCHAR(32),
    to_status   VARCHAR(32),
    actor_id    VARCHAR(64)   NOT NULL,
    actor_name  VARCHAR(200)  NOT NULL,
    message     TEXT,
    created_at  TIMESTAMPTZ   NOT NULL
);

CREATE INDEX case_event_case_idx ON case_event (case_id, id);

-- One row per year; see docs/adr/0005-registration-numbers.md.
CREATE TABLE registration_counter (
    year       INTEGER PRIMARY KEY,
    last_value BIGINT  NOT NULL
);
