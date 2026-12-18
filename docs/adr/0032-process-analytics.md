# 0032. Process analytics for heads of department

- Status: accepted
- Date: 2026-12-18

## Context

A head of department sees overdue requests (ADR 0010) but not why requests are slow: waiting in the queue, with a
clerk, for the citizen or for the head's own approval. Each of these needs a different fix.

## Decision

- **Phases come from the existing events**, nothing new is recorded: `SUBMITTED` starts the automatic check,
  `PRE_CHECK_COMPLETED` and `RELEASED` the queue, `ASSIGNED`, `INFO_PROVIDED` and `RETURNED_FOR_REVIEW` the clerk,
  `INFO_REQUESTED` the citizen, `DECISION_PROPOSED` the approval; `APPROVED`/`REJECTED` end it. A phase lasts until the
  next such event (window function `lead` over `case_event`), or until now for open requests.
- **`GET /api/back-office/analytics?days=30|90|365`** (heads only, their departments): per phase the median and 90th
  percentile of finished spans, how many requests are in it now and the oldest; per request type the volume, median
  days to a decision and share on time; the five open requests waiting longest in their phase.
- **Page `/analytics`** names the slowest phase (when it takes an hour or more), shows the medians as bars with the same
  values in a table, and links the waiting requests.

## Consequences

- Computed on each request in SQL; fine for a city hall's volume, cacheable later.
- Phases are only as precise as the events: time a clerk spends on a request before claiming it counts as queue time.
