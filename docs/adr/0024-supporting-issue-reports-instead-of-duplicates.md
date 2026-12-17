# 0024. Supporting issue reports instead of filing duplicates

- Status: accepted
- Date: 2026-12-17

## Context

A pothole in a busy street is reported by many people. Each report becomes a request that a clerk has to
open, match with the others and close, and the city hall still cannot tell whether one person or twenty are
affected. Merging duplicates after the fact would need a workflow of its own (which case survives, what
happens to the others' processes and notifications). The coordinates and the category are already in the form,
so most duplicates can be noticed before they are filed.

## Decision

- **Before filing**: while a citizen fills in a public issue report, the form asks
  `GET /api/cases/nearby-issues?lat&lng&category` for open reports (submitted, not yet decided) of the same
  category within **30 m**, at most five, nearest first. The distance is computed in SQL with the haversine
  formula on the JSONB coordinates; PostGIS is not needed for this volume.
- **Support instead of a duplicate**: `POST /api/cases/{id}/support` records the citizen in `issue_support`
  (one row per citizen and report, idempotent, audited as `ISSUE_SUPPORTED`). One's own report cannot be
  supported (409 `OWN_REPORT`). The citizen gets no case of their own and no notifications for it.
- **The clerk's view**: `GET /api/back-office/cases/{id}/nearby-issues` (department checked like the case
  itself) gives the supporters count and the other open reports within 30 m. Duplicates that were filed anyway
  are closed with the ordinary REJECT and a reason naming the report kept; no merge operation exists.
- **The public map** shows how many citizens a report stands for (the report plus its supporters), never who.
- Supports are personal data: they are in the citizen's export and deleted on erasure (ADR 0023).

## Consequences

- Fewer duplicates reach the clerks, and a report's support count is a cheap signal for priority.
- Reports more than 30 m apart, or filed under another category, are not matched; the clerk's panel is the
  safety net, and a wrong match costs only a click (the citizen can still file their own report).
- A supporter is not told when the report is solved; the public map shows it. Notifying supporters can be added
  later from `issue_support` without changing this design.
- Coordinates in the request are exact, so the nearby endpoint returns distances and dates only, never the
  description, address or reporter of someone else's report.
