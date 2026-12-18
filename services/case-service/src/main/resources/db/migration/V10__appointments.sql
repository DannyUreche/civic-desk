-- Counter appointments (ADR 0029). A department has a number of desks; each half-hour slot of a desk holds at most
-- one booked appointment, enforced by the partial unique indexes below rather than by application checks, so two
-- citizens booking the last desk at the same moment cannot both succeed. A cancelled row frees its desk.
CREATE TABLE appointment (
    id            UUID          PRIMARY KEY,
    reference     VARCHAR(12)   NOT NULL UNIQUE,
    department    VARCHAR(32)   NOT NULL,
    starts_at     TIMESTAMPTZ   NOT NULL,
    desk          SMALLINT      NOT NULL CHECK (desk > 0),
    citizen_id    VARCHAR(64)   NOT NULL,
    citizen_name  VARCHAR(200)  NOT NULL,
    case_id       UUID          REFERENCES civic_case (id),
    topic         VARCHAR(300),
    status        VARCHAR(16)   NOT NULL CHECK (status IN ('BOOKED', 'CANCELLED')),
    created_at    TIMESTAMPTZ   NOT NULL,
    cancelled_at  TIMESTAMPTZ
);

CREATE UNIQUE INDEX appointment_desk_slot_uq ON appointment (department, starts_at, desk) WHERE status = 'BOOKED';
CREATE UNIQUE INDEX appointment_citizen_slot_uq ON appointment (citizen_id, starts_at) WHERE status = 'BOOKED';
CREATE INDEX appointment_citizen_idx ON appointment (citizen_id, starts_at);
