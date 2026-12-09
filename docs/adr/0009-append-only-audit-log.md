# 0009. Append-only, hash-chained audit log

- Status: accepted
- Date: 2026-12-09

## Context

A city hall must be able to prove who did what to a case and when, and that the record was not
edited afterwards. The case timeline shown to citizens is not enough: it hides internal steps and a
database user could still change it.

## Decision

- Table `audit_log` records every state-changing action (case actions, request-type changes, SLA
  breaches) with actor, roles, action, entity and JSON details.
- It is append-only: a trigger rejects `UPDATE` and `DELETE` (also on `case_event`).
- Each row stores `hash = SHA-256(previous hash + row content)`. Rows are appended under a
  transaction-scoped advisory lock so the chain has no forks. Details are stored as the exact JSON
  text that was hashed (`TEXT`, not `JSONB`, which would reorder keys).
- Admins can list entries and run a verification that recomputes the whole chain and reports the
  first broken row.

## Alternatives considered

- **Only the trigger**: stops mistakes, not an owner of the database who drops the trigger. The hash
  chain makes such tampering detectable.
- **Event sourcing for the whole case**: a bigger change than the problem needs.
- **External log store (ELK, cloud audit)**: not available locally; can be added later as a copy.

## Consequences

- Appends are serialized by the advisory lock: fine for a city hall's volume, a bottleneck only at
  thousands of actions per second.
- Anyone able to rewrite the whole table and recompute every hash could still forge it; publishing
  the latest hash periodically (e.g. on the certificate verification page) would close that gap.
