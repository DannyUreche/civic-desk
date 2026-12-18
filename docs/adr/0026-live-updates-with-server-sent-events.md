# 0026. Live updates with Server-Sent Events

- Status: accepted
- Date: 2026-12-18

## Context

A citizen waiting for a decision, or a clerk watching the department's queue, saw changes only after a refresh;
the bell polled every 30 seconds. Notifications already decide who must hear about what (ADR 0012), so the
missing piece is getting them to an open browser as soon as they are stored.

## Decision

- **notification-service pushes each new notification** over `GET /api/live`, a Server-Sent Events stream. The
  recipients are exactly those of the inbox: the user, or everyone with the department and role it is addressed to.
  `CaseEventProcessor` publishes to the in-memory `LiveFeed` only after its transaction commits, so a browser
  that reloads in reaction finds the rows.
- **Only identifiers travel** (notification id, event type, case id, registration number, link). Pages reload
  their own data through the normal APIs, which keep enforcing access; nothing is rendered from the push itself
  except a short announcement.
- **Authentication as for any call**: the browser reads the stream with `fetch` and the Authorization header
  (`EventSource` cannot send headers, and tokens never go into URLs). The server ends the stream when the token
  expires; the client reconnects with the current token, with exponential backoff (2 s to 30 s) on errors.
- **Robustness**: one bounded queue per connection (64 events, drops the oldest) so a slow tab never holds up the
  RabbitMQ consumer; a heartbeat comment every 25 s keeps proxies from closing idle streams; `X-Accel-Buffering: no`
  for nginx-style proxies. The bell keeps its 30 s poll as a fallback.
- **The frontend** keeps one connection per signed-in tab (`LiveUpdates`), refreshes the bell, shows a polite
  `role="status"` announcement with a link, and pages call `useLiveReload(caseId, reload)`.

## Consequences

- Clerk decisions, requests for information and certificates appear for the citizen within a second, and new
  submissions appear in the clerks' queue without a refresh.
- `LiveFeed` is per instance. With several notification-service replicas, a user connected to one replica does not
  hear events consumed by another, and falls back to polling. Scaling out would bind one exclusive queue per replica
  to a fanout exchange; one replica is enough for a city hall.
- WebSockets were not needed: traffic is one-way, SSE works over plain HTTP/1.1 and HTTP/2 through Caddy and the
  ingress, and reconnection is simple.
