# 0029. Counter appointments

- Status: accepted
- Date: 2026-12-18

## Context

Some things still need a visit: picking up an original, signing in person, a question about a request. Citizens
queue without knowing how long it will take, and clerks cannot plan their day. A booking system is only worth
having if a booked place is never given twice, including when two people press the button at the same moment.

## Decision

- **Slots are computed, not stored**: working days that are not Romanian public holidays (fixed dates plus Orthodox
  Easter, Good Friday and Pentecost, computed), half-hour slots from 09:00 to 16:00 Europe/Bucharest, bookable from
  one hour to 30 days ahead. Each department has `civicdesk.appointments.desks` desks (default 2).
- **The database rules out double booking**: a booking is one `INSERT ... SELECT` of the lowest free desk, and the
  partial unique index `(department, starts_at, desk) WHERE status = 'BOOKED'` rejects a desk a concurrent booking
  took first; the service then tries the next desk and answers 409 `SLOT_FULL` when none is left. A second index stops
  a citizen holding two places at the same time (`ALREADY_BOOKED`). No locks, no check-then-insert race. A test fires
  eight simultaneous bookings at a two-desk slot and expects exactly two to succeed.
- **API** (case-service): `GET /api/public/appointments/slots?department&date` (free desks per slot, no names),
  `POST /api/appointments`, `GET /api/appointments`, `POST /api/appointments/{id}/cancel` (citizens; at most three
  upcoming, optionally linked to one of their submitted requests), `GET /api/back-office/appointments?date` (clerks,
  their departments only). Bookings and cancellations are audited.
- **Data rights (ADR 0023)**: the export lists the appointments; erasure deletes them (they are not public records).

## Consequences

- Citizens get a reference code and a desk; clerks see their day with names, reasons and linked requests.
- Holidays moved by government decision (extra days off) are not known; an administrator screen for closures would
  be the next step.
- No reminder email yet: it would be one more outbox event for notification-service.
