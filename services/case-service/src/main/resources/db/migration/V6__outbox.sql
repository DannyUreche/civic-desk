-- Transactional outbox (ADR 0011): events are written with the business change and published later.
CREATE TABLE outbox_event (
    id             UUID         PRIMARY KEY,
    aggregate_type VARCHAR(40)  NOT NULL,
    aggregate_id   VARCHAR(64)  NOT NULL,
    event_type     VARCHAR(60)  NOT NULL,
    routing_key    VARCHAR(100) NOT NULL,
    payload        TEXT         NOT NULL,
    occurred_at    TIMESTAMPTZ  NOT NULL,
    published_at   TIMESTAMPTZ,
    attempts       INTEGER      NOT NULL DEFAULT 0,
    last_error     TEXT
);

-- Only unpublished rows are scanned by the publisher.
CREATE INDEX outbox_event_pending_idx ON outbox_event (occurred_at) WHERE published_at IS NULL;
