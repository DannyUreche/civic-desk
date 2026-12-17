# 0021. Load tests with k6, Prometheus and Grafana

- Status: accepted
- Date: 2026-12-16

## Context

Functional tests prove that a request can be submitted, but not how the system behaves when many are
submitted at once. The submit path holds a lock on purpose: registration numbers must have no gaps (ADR 0005),
so each submission waits for the counter row until the previous one commits. How long that lock is held decides
how many submissions per second are possible. This needed measuring, not guessing.

## Decision

- **k6 scripts in `loadtest/`**, run in a container on the compose network (profile `loadtest`), so they need no
  local install and reach the services by name:
  - `browse.js`: up to 50 anonymous visitors loading the catalog, the figures and the open jobs.
  - `submit.js`: citizens filing tax certificates at a constant rate (draft, ID upload, submit). This exercises
    the counter lock, the outbox, Flowable and the call to document-service.
  - Thresholds fail the run: fewer than 1% failed requests; p95 under 500 ms for public reads and under 1.5 s
    for a submission.
- **Tokens are fetched once**, in `setup()`, with the local-testing password client. The test measures CivicDesk,
  not Keycloak, and many parallel logins to one account trip Keycloak's brute-force protection.
- **Prometheus and Grafana**, provisioned from files in `infra/docker/monitoring`. k6 pushes its metrics to
  Prometheus by remote write (nothing is scraped). A dashboard shows throughput, the slowest step's p95,
  failures, virtual users and a table per step, filtered by the `testid` tag of a run. Logins made in `setup()`
  are left out.
- Images are pinned (k6 2.4.0, Prometheus 3.17.0, Grafana 13.0.2). k6 has deprecated the remote-write output
  in favour of OpenTelemetry and plans to remove it in v3. Moving to OTLP means rewriting the dashboard's
  queries, so it waits until the image is upgraded.

## What the first run found

At 5 submissions a second on the development laptop (8 GB, every service in Docker), a quarter of the uploads
failed and the submit p95 was 30 s. The submit transaction took the number first, and only then hashed the
access code with BCrypt (tens of milliseconds by design) and called document-service over HTTP to lock the
documents. All that time the counter row was locked, which went against ADR 0005's own rule that the counter
must be updated as late as possible. Both steps now run before the number is taken.

| Submit test, 5 per second for 1 minute | Before | After |
|---|---|---|
| Failed requests | 10% | 0% |
| Submissions completed (of 300) | 140 | 301 |
| Submit p50 / p95 | 17 s / 30 s | 0.24 s / 0.45 s |

The browse test meets its thresholds: 77 requests a second, p95 between 64 and 105 ms, no errors.

## Alternatives considered

- **JMeter or Gatling**: capable, but the scripts would be XML or Scala/Java DSL. k6 scripts are plain
  JavaScript, close to the frontend's language, and the k6 image is small.
- **Load tests in CI**: shared runners give noisy timings, so thresholds would fail at random. The tests run on
  demand, before a release or after a change to the submit path.

## Consequences

- Locking the documents before taking the number means that if a later step fails, the case stays a draft with
  its documents locked; submitting again works. Before, a failure after the lock was rare but had the same result.
- `submit.js` creates real requests: run it against a database you can reset (`docker compose down -v`) or the
  public demo stack, which resets every night.
- Numbers from a laptop are a lower bound and a comparison between versions, not a capacity figure.
