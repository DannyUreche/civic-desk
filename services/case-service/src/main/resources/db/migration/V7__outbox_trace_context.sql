-- Distributed tracing (ADR 0015): the W3C traceparent of the request that wrote the event, so the
-- consumers' work joins the same trace even though the event is published later by another thread.
ALTER TABLE outbox_event ADD COLUMN trace_parent VARCHAR(128);
