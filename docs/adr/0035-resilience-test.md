# 0035. Resilience test: a message broker outage loses nothing

- Status: accepted
- Date: 2026-12-18

## Context

The design promises that a RabbitMQ outage never blocks citizens or loses events: case-service writes events to an
outbox in the business transaction and publishes them later with confirms (ADR 0011), consumers are idempotent
(ADR 0012) and reconnect. Unit and integration tests cover the parts; nothing showed the whole running system
surviving an outage.

## Decision

- **`e2e/resilience.spec.ts`** runs against the docker compose application: it stops the `rabbitmq` container, submits
  three requests through the public APIs (draft, identity card upload, submit), starts RabbitMQ again and then waits
  until each request has exactly one "submitted" notification (notification-service) and a finished document
  pre-check (document-service).
- It only runs with `E2E_CHAOS=1`, because it stops a container; CI sets it in a step after the end-to-end tests.
- Tokens come from Keycloak's development client with the demo password, like the other end-to-end tests.

## Consequences

- Submitting while the broker is down is shown to work for users, and the outbox, publisher retries, consumer
  reconnection and idempotency are checked together. The test takes about two minutes.
- Other faults (database failover, a slow document-service) are not covered; the same pattern can be extended.
