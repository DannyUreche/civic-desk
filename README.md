# CivicDesk

[![CI](https://github.com/DannyUreche/civic-desk/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/DannyUreche/civic-desk/actions/workflows/ci.yml)

A digital public-services portal for a Romanian city hall: citizens file requests online, clerks process
them through a BPMN workflow with an AI-assisted document check, and approved requests produce a PDF
certificate that anyone can verify by its QR code.

- **Citizens** fill in forms generated from data, upload documents, pay a (simulated) fee, follow the
  case and answer requests for more information. Anyone can check a request's status with its
  registration number and access code, without an account.
- **Clerks** work from department queues. An advisory pre-check reads each document (OCR or PDF text),
  checks numbers such as the CNP against the form and classifies it, with Claude on redacted text or local
  rules. Heads of department confirm sensitive decisions (four-eyes rule).
- **Every step** is recorded in a hash-chained, append-only audit log, measured against a deadline (SLA),
  and announced through events: in-app notifications and bilingual e-mails.
- **Approved requests** get a PDF certificate with a QR code. The public verification page compares the
  file's SHA-256, computed in the browser, with the one recorded at issue time.
- **An assistant** on the services page tells visitors which service fits their situation, with documents,
  fee and deadline, grounded only in the catalog (Claude, or keyword rules without an API key).
- **A public map** shows the issues citizens reported (potholes, lighting, garbage) and whether they are solved,
  with a table view for screen readers and nothing that identifies the reporter. Before filing, a citizen sees the
  open reports of the same problem within 30 m and can support one instead of adding a duplicate.
- **Data rights (GDPR)**: citizens download everything CivicDesk holds about them in one file and can delete
  their account; submitted requests stay, as the public records the city hall must keep.
- **Jobs (dossiers)**: an employer lists the documents a hiring file needs and the rules for each (issued in
  the last 3 months, still valid, at most 2 pages, in the candidate's name). Candidates upload them and an
  agent checks every file on upload, telling them in plain words what is wrong or missing before they send it.
- **Live updates**: a clerk's decision or request for information appears on the citizen's screen within
  seconds, and new requests appear in the clerks' queue, without a refresh (Server-Sent Events).
- **Forms that fill themselves**: upload your identity card and the CNP and address are read for you (OCR,
  checksum-validated, nothing stored), with a warning if the card has expired or is someone else's.
- **A copilot for clerks**: each case lists what to check (missing documents, expired cards, numbers that do not
  match) and drafts the request for information; an AI model only words it, the clerk edits and sends.
- **Counter appointments**: book a half-hour visit at a department's desk; the database makes double booking
  impossible even under simultaneous clicks, public holidays (Orthodox Easter included) are closed, clerks see their day.
- **Signed certificates**: every certificate PDF carries a digital signature that any PDF reader checks offline;
  the verification page names the signer and publishes its certificate.
- **Transparency**: open data on requests (CSV/JSON, no personal data) and daily public anchors of the audit chain,
  so a rewritten history is detectable even by someone outside the city hall.
- **Process analytics**: heads of department see where requests wait (queue, clerk, citizen, approval), the slowest
  phase and the requests waiting longest, all derived from the case history.
- **Installable and offline**: CivicDesk installs like an app on a phone; the catalogue and public pages open offline,
  and nothing personal is ever cached.
- **Supply-chain checks**: every image ships with an SBOM, and CI fails on known fixable HIGH/CRITICAL
  vulnerabilities, also weekly without a commit.
- **Resilience test**: CI stops RabbitMQ, submits requests, starts it again and checks that every notification and
  pre-check still happens exactly once.
- **Operations**: Prometheus metrics from every service (requests, errors, latency, queue depth, overdue
  cases, outbox backlog), a Grafana dashboard, and alerts e-mailed by Alertmanager when citizens would notice.

The issuing authority is fictional, and every certificate says it has no legal value. This is a portfolio
project.

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/home.png" alt="Home page with service figures"><br><sub>Home page</sub></td>
    <td width="50%"><img src="docs/screenshots/back-office-case.png" alt="A request under review with the copilot panel"><br><sub>Clerk: a request with the copilot</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/citizen.png" alt="A citizen's list of requests in every state"><br><sub>Citizen: my requests</sub></td>
    <td width="50%"><img src="docs/screenshots/back-office.png" alt="Clerk dashboard with a chart of submissions"><br><sub>Clerk: dashboard</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/issue-map.png" alt="Map of reported issues"><br><sub>Public map of reported issues</sub></td>
    <td width="50%"><img src="docs/screenshots/appointments.png" alt="Booking a counter visit"><br><sub>Counter appointments</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/transparency.png" alt="Open data and audit anchors"><br><sub>Transparency: open data</sub></td>
    <td width="50%"><img src="docs/screenshots/home-dark.png" alt="Home page in the dark theme"><br><sub>Dark theme</sub></td>
  </tr>
</table>

Seeded demo data, refreshed with `E2E_SCREENSHOTS=1 E2E_BASE_URL=http://localhost:8088 npx playwright test e2e/screenshots.spec.ts`
against the demo stack.

## Architecture

```mermaid
flowchart LR
    browser["Browser<br/>React + TypeScript"]
    kc["Keycloak<br/>OIDC, roles, departments"]
    case["case-service<br/>Java 21, Spring Boot, Flowable"]
    doc["document-service<br/>.NET 10, OCR, AI pre-check, PDF"]
    notif["notification-service<br/>.NET 10, in-app + e-mail"]
    mq[("RabbitMQ<br/>topic civicdesk.events")]
    pg[("PostgreSQL<br/>one database per service")]
    s3[("MinIO / S3<br/>documents, certificates")]
    mail["SMTP<br/>(Mailpit locally)"]

    browser -- "login (PKCE)" --> kc
    browser -- "REST + JWT" --> case & doc & notif
    doc -- "ownership checks<br/>(user's token)" --> case
    case -- "lock documents" --> doc
    case -- "outbox -> case.*" --> mq
    mq -- "case.submitted / case.approved" --> doc
    mq -- "case.#" --> notif
    case & doc & notif --> pg
    doc --> s3
    notif --> mail
```

| Component | Stack |
|---|---|
| case-service | Java 21, Spring Boot 4, Spring Security (resource server), Flowable 8 (BPMN), JPA, Flyway |
| document-service | .NET 10 minimal APIs, EF Core, MinIO (S3), Tesseract OCR, PdfPig, Claude API, QuestPDF, QRCoder, PDFsharp (signatures) |
| notification-service | .NET 10, RabbitMQ consumer (idempotent, dead-letter queue), MailKit |
| frontend | React 19, TypeScript (strict), Vite, Tailwind, react-oidc-context, i18next (ro/en) |
| platform | PostgreSQL, Keycloak, RabbitMQ, MinIO, Mailpit; Docker, Helm, Terraform, k3d; OpenTelemetry + Jaeger |
| quality | JUnit + Testcontainers, xUnit + WebApplicationFactory, Vitest, Playwright + axe-core, GitHub Actions |

### Design decisions

Each decision has an Architecture Decision Record in [docs/adr](docs/adr). Highlights:

| ADR | Decision |
|---|---|
| [0004](docs/adr/0004-request-types-as-data.md) | Request types (form schema, required documents, fee, SLA) are data, edited by an admin, not code |
| [0005](docs/adr/0005-registration-numbers.md) | Gapless registration numbers from a locked counter; access codes stored as BCrypt hashes |
| [0008](docs/adr/0008-workflow-with-flowable.md) | One embedded BPMN process; case status changes in the same transaction as the workflow task |
| [0009](docs/adr/0009-append-only-audit-log.md) | Append-only, hash-chained audit log, enforced by database triggers |
| [0011](docs/adr/0011-transactional-outbox.md) | Transactional outbox: an event exists if and only if the change was committed |
| [0013](docs/adr/0013-ai-document-pre-check.md) | AI pre-check is advisory only, sees redacted text only; numbers kept as HMAC fingerprints |
| [0014](docs/adr/0014-certificates-and-public-pages.md) | Verifiable certificates; public pages that do not leak whether a request exists |
| [0015](docs/adr/0015-distributed-tracing-with-opentelemetry.md) | One trace per user action, across HTTP and RabbitMQ (trace context stored in the outbox) |
| [0016](docs/adr/0016-kubernetes-deployment-with-helm-and-terraform.md) | Helm chart + Terraform on k3d; credentials never pass through Helm values |
| [0017](docs/adr/0017-end-to-end-tests-and-accessibility.md) | Playwright journey through the real services, with WCAG 2.2 AA checks on every page |
| [0018](docs/adr/0018-dossiers-checked-by-an-agent.md) | Dossiers: the agent recognizes documents, code checks the rules, the UI explains findings in the user's language |
| [0019](docs/adr/0019-public-demo-on-a-single-server.md) | Public demo on one server behind Caddy (HTTPS, one origin), shared demo accounts, data reset nightly |
| [0020](docs/adr/0020-citizen-assistant-grounded-in-the-catalog.md) | Citizen assistant: the catalog is its only knowledge, suggested codes are checked, keyword rules as fallback |
| [0021](docs/adr/0021-load-tests-with-k6.md) | k6 load tests with a Grafana dashboard; the first run found a lock held during BCrypt and an HTTP call (submit p95 30 s -> 0.45 s) |
| [0022](docs/adr/0022-contract-tests-as-shared-json-files.md) | Contract tests between services: shared JSON files in `contracts/`, verified by consumer and provider tests, no Pact |
| [0023](docs/adr/0023-citizen-data-export-and-erasure.md) | GDPR: each service exports its own part of a citizen's data; erasure deletes drafts, keeps submitted requests (legal records), then Keycloak deletes the login |
| [0024](docs/adr/0024-supporting-issue-reports-instead-of-duplicates.md) | Duplicate issue reports: show open reports within 30 m while filing, let citizens support one; clerks see supporters and similar reports, no merge |
| [0025](docs/adr/0025-metrics-and-alerts.md) | Prometheus metrics on a separate port per service, business gauges, alert rules e-mailed by Alertmanager, a Grafana dashboard |
| [0026](docs/adr/0026-live-updates-with-server-sent-events.md) | Live updates: notification-service pushes new notifications over SSE (fetch + bearer token), pages reload what changed |
| [0027](docs/adr/0027-form-auto-fill-from-an-identity-card.md) | Form auto-fill: document-service reads the identity card (OCR + rules, nothing stored), forms opt in by field names |
| [0028](docs/adr/0028-a-copilot-for-clerks.md) | Copilot for clerks: rules find the points to check, Claude only writes the summary and the draft message |
| [0029](docs/adr/0029-counter-appointments.md) | Counter appointments: computed slots, a partial unique index rules out double booking |
| [0030](docs/adr/0030-signed-certificates.md) | Signed certificates: CMS PDF signature with PDFsharp 6.2 (MIT), key from the environment or temporary |
| [0031](docs/adr/0031-transparency-open-data-and-audit-anchors.md) | Transparency: open data and daily anchors of the audit chain, checked by the audit verification |
| [0032](docs/adr/0032-process-analytics.md) | Process analytics: phases derived from case events, medians per phase for heads |
| [0033](docs/adr/0033-installable-web-app.md) | Installable web app: manifest and a service worker that caches only the shell and public data |
| [0034](docs/adr/0034-supply-chain-checks.md) | Supply-chain checks: CycloneDX SBOM and Trivy scan per image, weekly CI run |
| [0035](docs/adr/0035-resilience-test.md) | Resilience test: a broker outage during submissions loses no event, checked end to end |
| [0036](docs/adr/0036-security-review-and-hardening.md) | Security review: input bounded before expensive work, deny by default, real client addresses behind the ingress, retried event handlers |

## Running it

Prerequisite: Docker Desktop. Copy the settings file once and change the passwords:

```powershell
Copy-Item .env.example .env
```

**Everything in Docker** (no JDK, .NET or Node needed):

```powershell
docker compose --profile app up -d --build --wait     # infrastructure + the four application images
.\scripts\seed-demo.ps1                                # optional: requests in every state, all departments
```

**Development mode** (JDK 21+, .NET 10 SDK, Node 22+): `docker compose up -d` for the infrastructure,
then run each service from its folder (`.\mvnw.cmd spring-boot:run`, `dotnet run`, `npm run dev`). See
[CLAUDE.md](CLAUDE.md) for every command.

**Kubernetes** (k3d, Helm and Terraform: `winget install k3d.k3d Helm.Helm Hashicorp.Terraform`):

```powershell
.\scripts\k8s-up.ps1 -Tracing    # builds the images, creates the cluster, deploys with Terraform + Helm
```

**Public demo** (one server, HTTPS, demo accounts on the home page, data reset nightly; also runs
locally on http://localhost:8088): see [infra/demo](infra/demo/README.md).

| What | Docker / development | Kubernetes |
|---|---|---|
| Web app | http://localhost:5180 | http://civicdesk.localhost:8090 |
| Public tracking / verification | `/track`, `/verify` | same paths |
| Keycloak admin | http://localhost:8180 | same |
| E-mails (Mailpit) | http://localhost:8025 | same |
| Traces (Jaeger, `--profile observability`) | http://localhost:16686 | same |

Demo users (password: `DEMO_USER_PASSWORD` from `.env`): `citizen.ion` and `citizen.maria`
(citizens), `clerk.taxe`, `clerk.urbanism` and `clerk.lucrari` (clerks of the three departments), `head.urbanism`
(head of department), `admin`, `employer.nordic` (a fictional employer, for the jobs pages).

## Tests

| Suite | What it covers | Command |
|---|---|---|
| case-service (44) | API, workflow, audit chain, outbox, SLA, public tracking, against real PostgreSQL and RabbitMQ (Testcontainers) | `.\mvnw.cmd verify` |
| document-service (64) | uploads and file signatures, OCR and pre-check rules, certificates (PDF text and QR), on PostgreSQL + MinIO | `dotnet test` |
| notification-service (19) | recipients and texts, idempotent consumption, e-mail retries | `dotnet test` |
| frontend (47) | components, dynamic forms and validation, routing by role, runtime configuration | `npm test` |
| end-to-end (13) | citizen → clerk → certificate journey through the real services, public pages, WCAG 2.2 AA (axe) | `npm run e2e` |

Load tests (k6, Prometheus, Grafana; on demand, see [loadtest](loadtest/README.md)): 50 visitors browse at
77 requests a second with p95 under 110 ms; 5 submissions a second complete with p95 0.45 s (laptop, 8 GB).

GitHub Actions runs every suite affected by a change. It also builds the four images, lints the Helm
chart, validates Terraform, and runs the end-to-end suite against the whole application.

## Security and privacy

- Roles and departments come only from Keycloak tokens. Each API checks them, and a resource that
  belongs to someone else answers 404.
- Secrets live only in `.env` (git-ignored) or in Kubernetes Secrets created by Terraform.
- Uploaded files are identified by their content (magic bytes), not by their name.
- The AI receives redacted text only. Document text is never stored, and personal numbers are kept as
  HMAC fingerprints.
- Public pages reveal as little as possible: initials only, the same answer for "unknown" and "wrong
  code", and rate limits.
- The web app sends a strict Content-Security-Policy (no inline scripts or styles) built from its runtime URLs;
  the end-to-end tests fail on any violation, and CI runs an OWASP ZAP baseline scan against the whole app.
- Dependabot proposes weekly updates for every ecosystem (Maven, NuGet, npm, Docker images, Actions, Terraform),
  and the .NET restore treats known vulnerabilities as errors.
- Containers run as non-root users (the backends on read-only file systems), under the `restricted` Pod Security
  Standard.

## License

Copyright (c) 2026 Daniel Ureche. All rights reserved.

This repository is published for portfolio viewing only. No license is granted to copy, modify,
distribute or reuse any part of it without prior written permission. See [LICENSE](LICENSE).
