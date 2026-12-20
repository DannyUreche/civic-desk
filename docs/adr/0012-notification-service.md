# 0012. Idempotent notification consumer with email retries and in-app inbox

- Status: accepted
- Date: 2026-12-09

## Context

notification-service turns case events into emails (citizens) and in-app notifications (citizens
and staff). Messages can arrive twice, the mail server can be down, and a message that always fails
must not block the queue.

## Decision

- Queue `notification-service.case-events` (durable, bound to `case.#` on `civicdesk.events`),
  manual acknowledgements, prefetch 10. Messages that fail are rejected without requeue and go to
  the dead-letter queue `notification-service.case-events.dlq` for inspection.
- Idempotency: the event id is inserted into `processed_event` in the same database transaction as
  the notifications; a duplicate hits the primary key and is acknowledged without effect.
- Emails are not sent while consuming. They are stored with the notification (`email_status`
  PENDING) and `EmailDispatcher` sends them via SMTP (Mailpit locally), retrying up to 5 times with
  backoff. A slow or failing mail server never blocks the queue. Each email is claimed by locking its row
  (`FOR UPDATE SKIP LOCKED`) until the outcome is saved, so several instances (replicas, the old pod during a
  rolling update) never send the same email twice; a crash between sending and saving can still repeat one.
- In-app notifications are addressed either to a user (`sub`) or to a department and role (staff);
  read state is kept per user. The API is `/api/notifications` (any authenticated user).
- Texts are bilingual (Romanian and English): emails contain both, the UI shows the user's language.

## Alternatives considered

- **Requeue on failure**: a poison message would loop forever.
- **Send email inside the consumer**: an SMTP outage would stop all in-app notifications too.
- **Staff emails**: would require reading users from Keycloak's admin API; staff get in-app
  notifications for now.

## Consequences

- At most one email per event and recipient, even with redelivery.
- The DLQ needs monitoring (Phase 7: alerts) and a manual replay procedure.
