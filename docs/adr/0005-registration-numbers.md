# 0005. Gapless yearly registration numbers from a counter table

- Status: accepted
- Date: 2026-12-08

## Context

Every submitted case gets a registration number such as `CD-2026-000123`, like the paper register
(registratura) of a city hall. Citizens quote it on the phone and on paper. Requirements:

- unique, human-readable, restarts at 1 every year;
- no gaps: a register with missing numbers raises questions in an audit;
- safe when many citizens submit at the same moment (several case-service instances later).

## Decision

A `registration_counter(year, last_value)` table, incremented in the **same transaction** that
submits the case, with a single atomic statement:

```sql
INSERT INTO registration_counter (year, last_value) VALUES (:year, 1)
ON CONFLICT (year) DO UPDATE SET last_value = registration_counter.last_value + 1
RETURNING last_value;
```

PostgreSQL locks the year's row until the transaction ends, so concurrent submissions wait for
each other for a few milliseconds and never get the same number. If the submission fails and rolls
back, the increment is rolled back too, so no number is lost. The year comes from a `Clock` in the
`Europe/Bucharest` zone. The number is assigned on submission, not when a draft is created, so
abandoned drafts do not consume numbers.

## Alternatives considered

- **PostgreSQL SEQUENCE** – fastest and lock-free, but sequences are not transactional: a rolled
  back submission leaves a gap, and resetting every year needs a scheduled job or one sequence per year.
- **`SELECT max(...) + 1`** – race condition: two transactions read the same max.
- **UUIDs** – unique, but not something a citizen can read over the phone.

## Consequences

- Submissions are serialized per year only for the short counter update (fine for a city hall's
  volume; a very high-traffic system would prefer a sequence and accept gaps).
- The counter must be updated as late as possible in the submit transaction to keep the lock short. BCrypt and the
  calls to document-service run before that transaction, outside any, so they hold neither the lock nor a pooled
  connection; the transaction then checks the draft again, as it may have changed meanwhile.
