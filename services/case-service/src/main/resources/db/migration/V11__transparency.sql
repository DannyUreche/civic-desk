-- Daily anchors of the audit chain (ADR 0031): the hash of the last audit entry of each day, published so anyone can
-- keep a copy and later prove that history before it was not rewritten. Append-only, like the chain itself.
CREATE TABLE audit_anchor (
    day            DATE         PRIMARY KEY,
    last_entry_id  BIGINT       NOT NULL,
    last_hash      CHAR(64)     NOT NULL,
    entries        BIGINT       NOT NULL,
    anchored_at    TIMESTAMPTZ  NOT NULL
);

CREATE TRIGGER audit_anchor_append_only
    BEFORE UPDATE OR DELETE ON audit_anchor
    FOR EACH ROW EXECUTE FUNCTION reject_history_change();

CREATE TRIGGER audit_anchor_no_truncate
    BEFORE TRUNCATE ON audit_anchor
    FOR EACH STATEMENT EXECUTE FUNCTION reject_history_change();
