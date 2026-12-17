-- Duplicate issue reports (ADR 0024): a citizen who finds an open report of the same problem nearby supports it
-- instead of filing another one. One row per citizen and report; the count tells the clerk how many people care.
CREATE TABLE issue_support (
    case_id      UUID         NOT NULL REFERENCES civic_case (id),
    supporter_id VARCHAR(64)  NOT NULL,
    supported_at TIMESTAMPTZ  NOT NULL,
    PRIMARY KEY (case_id, supporter_id)
);

CREATE INDEX issue_support_supporter_idx ON issue_support (supporter_id);
