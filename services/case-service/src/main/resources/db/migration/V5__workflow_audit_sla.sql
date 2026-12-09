-- Phase 3: case workflow (ADR 0008), append-only audit log (ADR 0009), SLA tracking (ADR 0010).

-- All request types run the shared BPMN process; the approval step is switched on per type.
ALTER TABLE request_type ADD COLUMN requires_approval BOOLEAN NOT NULL DEFAULT FALSE;
UPDATE request_type SET process_key = 'civicCase';
UPDATE request_type SET requires_approval = TRUE WHERE code = 'URBANISM_CERTIFICATE';

-- Who is working on the case, who proposed the decision (four-eyes check), and the SLA clock.
ALTER TABLE civic_case
    ADD COLUMN process_instance_id VARCHAR(64),
    ADD COLUMN requires_approval   BOOLEAN      NOT NULL DEFAULT FALSE,
    ADD COLUMN assignee_id         VARCHAR(64),
    ADD COLUMN assignee_name       VARCHAR(200),
    ADD COLUMN proposed_by_id      VARCHAR(64),
    ADD COLUMN proposed_by_name    VARCHAR(200),
    ADD COLUMN proposed_decision   VARCHAR(16),
    ADD COLUMN decision_reason     TEXT,
    ADD COLUMN sla_paused_at       TIMESTAMPTZ,
    ADD COLUMN sla_breached_at     TIMESTAMPTZ,
    ADD COLUMN closed_at           TIMESTAMPTZ;

CREATE INDEX civic_case_assignee_idx ON civic_case (assignee_id, status);
-- Open cases that the SLA monitor scans.
CREATE INDEX civic_case_sla_open_idx ON civic_case (sla_due_at)
    WHERE sla_breached_at IS NULL AND closed_at IS NULL AND status <> 'DRAFT';

-- Internal steps (assignment, SLA breach) are kept in the timeline but hidden from the citizen.
ALTER TABLE case_event ADD COLUMN visible_to_applicant BOOLEAN NOT NULL DEFAULT TRUE;

-- Every state-changing action. Rows are chained by hash; details is the exact JSON text that was hashed.
CREATE TABLE audit_log (
    id           BIGSERIAL    PRIMARY KEY,
    occurred_at  TIMESTAMPTZ  NOT NULL,
    actor_id     VARCHAR(64)  NOT NULL,
    actor_name   VARCHAR(200) NOT NULL,
    actor_roles  VARCHAR(200) NOT NULL,
    action       VARCHAR(60)  NOT NULL,
    entity_type  VARCHAR(40)  NOT NULL,
    entity_id    VARCHAR(64)  NOT NULL,
    details      TEXT         NOT NULL,
    prev_hash    CHAR(64)     NOT NULL,
    hash         CHAR(64)     NOT NULL UNIQUE
);

CREATE INDEX audit_log_entity_idx ON audit_log (entity_type, entity_id, id);

-- Append-only: history tables can only grow.
CREATE FUNCTION reject_history_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION '% is append-only: % is not allowed', TG_TABLE_NAME, TG_OP
        USING ERRCODE = 'insufficient_privilege';
END;
$$;

CREATE TRIGGER audit_log_append_only
    BEFORE UPDATE OR DELETE ON audit_log
    FOR EACH ROW EXECUTE FUNCTION reject_history_change();

CREATE TRIGGER audit_log_no_truncate
    BEFORE TRUNCATE ON audit_log
    FOR EACH STATEMENT EXECUTE FUNCTION reject_history_change();

CREATE TRIGGER case_event_append_only
    BEFORE UPDATE OR DELETE ON case_event
    FOR EACH ROW EXECUTE FUNCTION reject_history_change();
