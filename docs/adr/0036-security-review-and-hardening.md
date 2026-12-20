# 0036. Security review and hardening

- Status: accepted
- Date: 2026-12-20

## Context

Before the application is shown publicly, the whole repository was reviewed for vulnerabilities, leaked keys and
bugs: the git history and working tree (gitleaks and a key-format scan), dependencies (`npm audit`,
`dotnet list package --vulnerable`, Trivy), the demo's Caddy routes, the Keycloak realm, and every service by reading
the code and sending malformed or oversized input to the running stack. No key had ever been committed and no
dependency had a known fixable vulnerability. The findings were in the application itself: inputs that cost far more
than they should, defaults that were open, and failure paths that lost work or turned into errors.

## Decision

Each finding was fixed with a test that failed before, in its own commit:

- **Bounded input before expensive work.** Public tracking checks the format of the number and code before BCrypt and
  keeps a bounded number of keys (IPv6 clients per /64). Form values are length-checked before patterns; an
  administrator's pattern may read one million characters per value. Image headers are read before OCR decodes a
  bitmap (at most 20 megapixels, 16 384 px a side). PDFs are read to 20 pages, two at a time, and their streams may
  decode to 8 MB: PdfPig inflates a stream whole, so Flate, LZW and run-length data are measured with a small buffer
  first (a 255 KB file inflating to 256 MB had needed 641 MB, past the container's 512 MB). A case holds at most 20
  documents the citizen can still delete and 40 in all (a request for information adds a round; the lock call
  carries the citizen's token, so it cannot be what bounds a draft), and a user may upload 30 files a minute. A user holds at most 10 live streams.
- **Closed by default.** The .NET services need a signed-in user unless an endpoint says `AllowAnonymous`, as
  case-service already did with `anyRequest().authenticated()`. JwtBearer's grace past a token's expiry is one minute,
  not five. Development ports are published on 127.0.0.1 only. Open registration has a password policy. The shared
  demo accounts cannot start Keycloak's self-service actions (password, one-time codes, passkeys) through `kc_action`.
- **Real client addresses behind the ingress.** The chart lets the services trust the ingress's `X-Forwarded-For`, so
  per-client limits count visitors instead of the Traefik pod. The services are only reachable through the ingress
  (ClusterIP), as in the demo, where only Caddy publishes ports.
- **Failures that heal.** Message handlers are retried after 1, 5 and 15 seconds before an event is dead-lettered.
  Timeouts count as failures: catch filters test the caller's own cancellation token, because an HTTP timeout is an
  `OperationCanceledException` as well. Malformed requests get 4xx problems with stable codes instead of 500s.
- **Correct under at-least-once delivery.** Each certificate PDF is stored under its own id, so a duplicate delivery
  can neither overwrite nor delete the recorded file.

## Alternatives considered

- **A rate-limiting proxy in front of everything** instead of limits in the services: the limits that matter here
  depend on the user or the case (documents per case, streams per user, failures per registration number), which
  only the service knows.
- **Rejecting large images outright at upload**: a large photo of a real document is a legitimate upload; only its
  automatic reading is skipped, and the clerk still sees the file.
- **A dead-letter retry queue with a TTL** instead of retries in the consumer: more broker topology for the same
  effect on short outages; longer outages already keep messages in the queue (ADR 0035).

## Consequences

- The limits are constants in code; raising one is a code change with its test.
- Every new public endpoint must say `AllowAnonymous`, and `AuthorizationTests` fails if a non-public path does.
- With Docker on Linux, k3d needs `BIND_ADDRESS=0.0.0.0` to reach the compose services.
- The forwarded headers are trusted from any address: the chart must keep the services behind the ingress.
- The tracking limiter fails closed. Someone who fills it (100 000 keys, within reach of an attacker with thousands of
  IPv6 /64 networks) makes public tracking answer 429 to new clients and registration numbers until the attempts
  expire (15 minutes), but never gets guesses that go uncounted. A shared store (Redis) with coarser network keys is
  the next step if that happens.
- Not changed, and accepted for a portfolio demo: GitHub Actions are pinned by tag, not by commit; the chart has no
  NetworkPolicy; with failed logins, a visitor can make Keycloak's brute-force protection lock a shared demo account
  for up to 15 minutes (its temporary lockout).
