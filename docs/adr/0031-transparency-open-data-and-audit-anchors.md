# 0031. Transparency: open data and audit anchors

- Status: accepted
- Date: 2026-12-18

## Context

Romanian public institutions must publish data of public interest, and trust in a digital city hall depends on more
than its own word. The audit log is hash-chained (ADR 0009), but the chain only proves integrity to someone who can
read the database: an administrator with write access could rewrite a row and recompute every hash after it.

## Decision

- **Open data** (case-service, public): `GET /api/public/open-data/requests.csv` and `.json`, one row per month,
  department and service for the last twelve months: submitted, approved, rejected, still open, median days to a
  decision and share decided on time. Counts and durations only, never a person, number or text.
- **Daily anchors**: `AuditAnchors` records, for every finished day (Romanian time), the id, hash and position of its
  last audit entry in `audit_anchor` (append-only, like the log). It runs hourly and catches up a missed week.
  `GET /api/public/audit-anchors` publishes the last 90.
- **Verification uses them**: `GET /api/admin/audit/verify` also checks that each anchored entry still has the published
  hash and position, and reports `firstBrokenAnchor`. A rewritten history passes the chain check only by changing
  hashes that someone outside may already hold.
- **A public page** `/transparency` shows monthly totals (filterable by department), the download links and the recent
  anchors with an explanation.

## Consequences

- Anchors protect only if someone keeps them outside CivicDesk: a journalist, an archive, or a scheduled job that
  commits the JSON to a public repository. Publishing them to a timestamping service or a public ledger is a later step.
- The open data is aggregated on each request; at a city's volume it is cheap, and it can be cached if it grows.
