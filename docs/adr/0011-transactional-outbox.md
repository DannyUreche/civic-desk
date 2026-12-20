# 0011. Case events through a transactional outbox and RabbitMQ

- Status: accepted
- Date: 2026-12-09

## Context

Citizens and staff must be told when something happens to a case (submitted, more information
needed, decided, deadline exceeded). Sending emails from case-service inside the business
transaction would couple it to the mail server and could notify about changes that are then rolled
back; publishing to RabbitMQ after commit can lose the event if the process dies in between.

## Decision

- case-service writes an `outbox_event` row in the same transaction as the case change
  (`CaseHistory.record`), so an event exists if and only if the change was committed.
- `OutboxPublisher` (scheduled, every 2 s by default) reads unpublished rows with
  `FOR UPDATE SKIP LOCKED`, publishes them to the durable topic exchange `civicdesk.events` with
  routing key `case.<event>` (persistent messages, publisher confirms) and marks them published.
  Failures are retried with the attempt count and last error stored on the row.
- Delivery is at-least-once: every message carries a unique `eventId` and consumers must be
  idempotent.
- Event payloads are self-contained (case, registration number, request type name in RO/EN,
  applicant, department, the message visible to the citizen), so consumers never call back.

## Alternatives considered

- **Publish directly after commit** (`@TransactionalEventListener`): simpler, but a crash between
  commit and publish loses the event.
- **Change data capture (Debezium)**: no polling, but another heavy component for an 8 GB laptop.
- **Kafka**: better for replay and high volume; RabbitMQ is already part of the stack and fits the
  routing and per-consumer queues we need.

## Consequences

- Events reach RabbitMQ a couple of seconds after the change; acceptable for notifications.
- Published rows are deleted after `OUTBOX_RETENTION` (7 days by default, checked hourly): their payload holds
  the applicant's name and e-mail address, and a delivered event has no further use. Unpublished rows stay,
  however old.
- Ordering is per case only as long as one publisher instance runs; consumers must not assume a
  global order.
