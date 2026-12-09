# 0010. SLA tracking with a paused clock and a scheduled monitor

- Status: accepted
- Date: 2026-12-09

## Context

Each request type has a legal processing time in days (e.g. 30 days for an urbanism certificate,
OG 27/2002). The time does not run while the city hall waits for the citizen to complete the file.
Clerks need to see what is due soon, and breaches must be recorded.

## Decision

- `civic_case.sla_due_at` is set at submission. While a case is in `NEEDS_INFO` the clock is paused
  (`sla_paused_at`); when the citizen answers, the due date moves forward by the paused time.
- A scheduled job (`SlaMonitor`, every minute by default) marks open cases past their due date
  (`sla_breached_at`), adds an internal timeline event and an audit entry. It selects rows with
  `FOR UPDATE SKIP LOCKED`, so several instances of the service can run it safely.
- The API derives an SLA state for each case: `ON_TRACK`, `DUE_SOON` (less than 20% of the time left),
  `OVERDUE`, `PAUSED`; the queue is sorted by due date.

## Alternatives considered

- **BPMN timer boundary events**: a timer has a fixed date, so pausing and moving it needs extra
  process logic, and it requires the async executor. Kept as an option for escalations.
- **Computing breaches only on read**: no record of when the breach happened and nothing to notify.

## Consequences

- Days are calendar days; working days and public holidays can be added in the due-date calculation.
- Phase 4 will publish an event on breach so notification-service can alert the head of department.
