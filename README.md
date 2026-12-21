# CivicDesk

[![CI](https://github.com/DannyUreche/civic-desk/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/DannyUreche/civic-desk/actions/workflows/ci.yml)

**A city hall that works online.** Citizens file requests from home and follow them like a parcel. Clerks
process the requests in a BPMN workflow, with an AI that reads the attached documents first. An approved request
ends in a signed PDF certificate that anyone can verify by scanning its QR code.

CivicDesk has three services in two languages (Java and .NET), a React front end, events over RabbitMQ, and
Keycloak for identity. It runs on Docker, Kubernetes (Helm + Terraform) or one public server. It is a portfolio
project: the issuing authority is fictional, and every certificate says it has no legal value.

![The home page](docs/screenshots/home.png)

## At a glance

| | |
|---|---|
| **Services** | case-service (Java 21, Spring Boot 4, Flowable 8), document-service and notification-service (.NET 10), frontend (React 19, TypeScript strict) |
| **Patterns** | Transactional outbox, idempotent consumers, BPMN workflow, hash-chained audit log, contract tests, Server-Sent Events |
| **AI** | Claude reads documents, helps clerks and answers citizens; it advises only, sees only redacted text, and every feature works without it |
| **Tests** | About 370 automated tests, plus load tests (k6), a resilience test, WCAG 2.2 AA checks on every page and an OWASP ZAP scan in CI |
| **Decisions** | 36 [Architecture Decision Records](docs/adr): what was chosen, what was rejected and why |

## Engineering stories

Short accounts of problems found and how they were solved. Each one links to the code or the decision.

**The load test that found a hidden lock.** The first k6 run put 5 submissions a second through the app, and the
p95 was 30 seconds. Each submission held the registration-number counter lock (gapless numbers, [ADR 0005](docs/adr/0005-registration-numbers.md))
while it hashed the access code and called another service. The fix moved slow work in front of the lock, and later
outside any transaction, so no database connection waits on BCrypt or HTTP. The p95 became 0.45 s ([ADR 0021](docs/adr/0021-load-tests-with-k6.md)).

**Exactly-once effects over at-least-once delivery.** A case change and its event are written in one transaction
([OutboxWriter](services/case-service/src/main/java/ro/civicdesk/caseservice/outbox/OutboxWriter.java)) and published later with publisher
confirms ([OutboxPublisher](services/case-service/src/main/java/ro/civicdesk/caseservice/outbox/OutboxPublisher.java)).
Consumers record each event id in the same transaction as its effect. A [resilience test](frontend/e2e/resilience.spec.ts)
stops RabbitMQ in CI, submits requests and starts it again. It then expects every notification and every document check
exactly once ([ADR 0011](docs/adr/0011-transactional-outbox.md), [ADR 0035](docs/adr/0035-resilience-test.md)).

**A 255 KB PDF that becomes 256 MB.** A security review found that a compressed PDF could make the text extractor
use 641 MB, more than the container's 512 MB. [PdfDecodeBudget](services/document-service/src/DocumentService.Api/PreCheck/PdfDecodeBudget.cs)
measures what each Flate, LZW or run-length stream will decode to before the PDF library inflates it, and refuses
filters whose output cannot be measured. Images are judged by their header before OCR decodes them
([ADR 0036](docs/adr/0036-security-review-and-hardening.md)).

**Two replicas, every e-mail twice.** With two instances of notification-service, both picked the same pending e-mails.
Each e-mail is now claimed with `FOR UPDATE SKIP LOCKED` until its outcome is saved
([EmailDispatcher](services/notification-service/src/NotificationService.Api/Email/EmailDispatcher.cs)). A test runs
two dispatchers against one database.

**Double booking ruled out by the database.** Counter appointments use a partial unique index, so two clicks can
never take the same desk. A per-citizen advisory lock makes the "three upcoming visits" limit hold under parallel
requests ([AppointmentService](services/case-service/src/main/java/ro/civicdesk/caseservice/appointment/AppointmentService.java)).

**A history nobody can rewrite quietly.** The audit log is append-only (database triggers) and hash-chained
([AuditLog](services/case-service/src/main/java/ro/civicdesk/caseservice/audit/AuditLog.java)). Every day an anchor of the
chain is published ([AuditAnchors](services/case-service/src/main/java/ro/civicdesk/caseservice/transparency/AuditAnchors.java)),
so even someone outside the city hall can detect a rewrite ([ADR 0009](docs/adr/0009-append-only-audit-log.md), [ADR 0031](docs/adr/0031-transparency-open-data-and-audit-anchors.md)).

**AI with guardrails.** The document check never changes a case. Code extracts and checks the numbers (CNP checksum,
expiry, the applicant's name), and the model only classifies the text, after the name and numbers are removed
([FieldExtractor](services/document-service/src/DocumentService.Api/PreCheck/FieldExtractor.cs)). That includes names
written with decomposed Romanian diacritics, a case found in review. Document text is never stored. Numbers are kept only as
HMAC fingerprints. Without an API key, rules take over ([ADR 0013](docs/adr/0013-ai-document-pre-check.md)).

## Where to look in the code

| If you are interested in | Start here |
|---|---|
| Workflow and the four-eyes rule | [civic-case.bpmn20.xml](services/case-service/src/main/resources/processes/civic-case.bpmn20.xml), [CaseWorkflow](services/case-service/src/main/java/ro/civicdesk/caseservice/casefile/CaseWorkflow.java) |
| Forms defined as data, validated on the server | [FormDataValidator](services/case-service/src/main/java/ro/civicdesk/caseservice/requesttype/schema/FormDataValidator.java), [ADR 0004](docs/adr/0004-request-types-as-data.md) |
| Gapless numbers under concurrency | [RegistrationNumberGenerator](services/case-service/src/main/java/ro/civicdesk/caseservice/casefile/RegistrationNumberGenerator.java) |
| Contracts between services, tested on both sides | [contracts/](contracts), [ADR 0022](docs/adr/0022-contract-tests-as-shared-json-files.md) |
| Live updates without WebSockets | [LiveFeed](services/notification-service/src/NotificationService.Api/Live/LiveFeed.cs), [ADR 0026](docs/adr/0026-live-updates-with-server-sent-events.md) |
| Signed, verifiable certificates | [CertificateSigner](services/document-service/src/DocumentService.Api/Certificates/CertificateSigner.cs), [ADR 0030](docs/adr/0030-signed-certificates.md) |
| The security review and what it changed | [ADR 0036](docs/adr/0036-security-review-and-hardening.md) |

## What it does

**For citizens**
- Fill in forms generated from data, upload documents, pay a simulated fee, and answer the clerk's questions.
  Updates arrive on screen within seconds.
- Upload an identity card and the form fills itself: OCR reads it, the CNP checksum is verified, and nothing is stored.
- Before reporting a pothole, see the open reports within 30 m and support one instead of filing a duplicate.
- Book a visit at a department's counter. Public holidays are closed, Orthodox Easter included.
- Download everything CivicDesk holds about you, or delete your account (GDPR). Submitted requests stay, as public records.

**For clerks and heads of department**
- Department queues with deadlines (SLA). The clock pauses while the citizen is asked for information.
- A copilot lists what to check: missing documents, expired cards, numbers that do not match the form. It drafts
  the question for the citizen, and the clerk edits it.
- Heads of department confirm decisions (four-eyes rule). Process analytics show where requests wait longest.

**For everyone, without an account**
- Track a request with its number and access code.
- Verify a certificate: the browser computes the PDF's SHA-256 and compares it with the recorded one.
- An assistant tells visitors which service fits their situation, grounded only in the catalog.
- A map of reported issues, open data (CSV/JSON) and the public audit anchors.
- The app installs on a phone, and the public pages open offline.

**Hiring dossiers**: an employer lists the documents a hiring file needs and the rule for each, for example
"issued in the last 3 months" or "in the candidate's name". An agent checks every file on upload and tells the
candidate in plain words what is wrong.

## Screenshots

Taken from the seeded demo by a Playwright script ([screenshots.spec.ts](frontend/e2e/screenshots.spec.ts)), so they show the current build.

**Citizens**

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/citizen.png" alt="A citizen's requests in every state"><br><sub>My requests, in every state</sub></td>
    <td width="50%"><img src="docs/screenshots/wizard.png" alt="The new request wizard"><br><sub>A new request: the form is built from data</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/dossier-agent.png" alt="A job application checked by the agent"><br><sub>A job file: the agent checks every document</sub></td>
    <td width="50%"><img src="docs/screenshots/citizen-certificate.png" alt="An approved request with its certificate"><br><sub>Approved: the signed certificate and its code</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/notifications.png" alt="The notification inbox"><br><sub>Notifications, delivered live</sub></td>
    <td width="50%"><img src="docs/screenshots/appointments.png" alt="Booking a counter visit"><br><sub>Booking a visit at the counter</sub></td>
  </tr>
</table>

**Clerks and heads of department**

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/back-office-case.png" alt="A request under review with the copilot"><br><sub>A request under review: the copilot lists what to check</sub></td>
    <td width="50%"><img src="docs/screenshots/back-office.png" alt="The clerk's dashboard"><br><sub>The department's dashboard</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/analytics.png" alt="Where requests wait"><br><sub>Process analytics: where requests wait</sub></td>
    <td width="50%"><img src="docs/screenshots/audit.png" alt="The audit log, checked intact"><br><sub>The hash-chained audit log, checked in one click</sub></td>
  </tr>
</table>

**Public pages and trust**

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/verify.png" alt="A verified certificate with its signer"><br><sub>Anyone can verify a certificate and its signature</sub></td>
    <td width="50%"><img src="docs/screenshots/assistant.png" alt="The assistant suggesting a service"><br><sub>The assistant picks the right service</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/issue-map.png" alt="Map of reported issues"><br><sub>Reported issues on the map</sub></td>
    <td width="50%"><img src="docs/screenshots/transparency.png" alt="Open data and audit anchors"><br><sub>Open data and the public audit anchors</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/home.png" alt="The home page"><br><sub>The home page</sub></td>
    <td width="50%"><img src="docs/screenshots/dossiers.png" alt="Published jobs"><br><sub>Jobs with their document requirements</sub></td>
  </tr>
</table>

**Administration, dark theme and phone**

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/admin-request-types.png" alt="Request types edited by an administrator"><br><sub>Services are data, edited by an administrator</sub></td>
    <td width="50%"><img src="docs/screenshots/employer.png" alt="The employer's dossiers"><br><sub>An employer's hiring dossiers</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/command-palette.png" alt="The command palette"><br><sub>Ctrl+K: pages, actions and registration numbers</sub></td>
    <td width="50%"><img src="docs/screenshots/issue-map-dark.png" alt="The issue map in the dark theme"><br><sub>Dark theme</sub></td>
  </tr>
</table>

<p>
  <img src="docs/screenshots/mobile-home.png" alt="The home page on a phone" width="260">
  &nbsp;
  <img src="docs/screenshots/mobile-services.png" alt="The services on a phone" width="260">
  &nbsp;
  <img src="docs/screenshots/home-dark.png" alt="The home page in the dark theme" width="420">
</p>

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
| notification-service | .NET 10, RabbitMQ consumer (idempotent, dead-letter queue), MailKit, Server-Sent Events |
| frontend | React 19, TypeScript (strict), Vite, Tailwind, react-oidc-context, i18next (Romanian and English) |
| platform | PostgreSQL, Keycloak, RabbitMQ, MinIO, Mailpit; Docker, Helm, Terraform, k3d; Caddy for the public demo |
| observability | OpenTelemetry traces across HTTP and RabbitMQ (Jaeger), Prometheus metrics, a Grafana dashboard, Alertmanager |

Each service owns its database. No service reads another service's tables: they call each other's APIs, with
the user's own token, or react to events.

<details>
<summary><b>All 36 design decisions (ADRs)</b></summary>

| ADR | Decision |
|---|---|
| [0004](docs/adr/0004-request-types-as-data.md) | Request types (form schema, required documents, fee, SLA) are data, edited by an admin, not code |
| [0005](docs/adr/0005-registration-numbers.md) | Gapless registration numbers from a locked counter; access codes stored as BCrypt hashes |
| [0008](docs/adr/0008-workflow-with-flowable.md) | One embedded BPMN process; case status changes in the same transaction as the workflow task |
| [0009](docs/adr/0009-append-only-audit-log.md) | Append-only, hash-chained audit log, enforced by database triggers |
| [0010](docs/adr/0010-sla-tracking.md) | Deadlines per request type; the clock pauses while the citizen is asked for information |
| [0011](docs/adr/0011-transactional-outbox.md) | Transactional outbox: an event exists if and only if the change was committed |
| [0012](docs/adr/0012-notification-service.md) | Notifications: idempotent consumer, dead-letter queue, e-mails sent apart from consumption |
| [0013](docs/adr/0013-ai-document-pre-check.md) | AI pre-check is advisory only, sees redacted text only; numbers kept as HMAC fingerprints |
| [0014](docs/adr/0014-certificates-and-public-pages.md) | Verifiable certificates; public pages that do not leak whether a request exists |
| [0015](docs/adr/0015-distributed-tracing-with-opentelemetry.md) | One trace per user action, across HTTP and RabbitMQ (trace context stored in the outbox) |
| [0016](docs/adr/0016-kubernetes-deployment-with-helm-and-terraform.md) | Helm chart + Terraform on k3d; credentials never pass through Helm values |
| [0017](docs/adr/0017-end-to-end-tests-and-accessibility.md) | Playwright journey through the real services, with WCAG 2.2 AA checks on every page |
| [0018](docs/adr/0018-dossiers-checked-by-an-agent.md) | Dossiers: the agent recognizes documents, code checks the rules, the UI explains findings in the user's language |
| [0019](docs/adr/0019-public-demo-on-a-single-server.md) | Public demo on one server behind Caddy (HTTPS, one origin), shared demo accounts, data reset nightly |
| [0020](docs/adr/0020-citizen-assistant-grounded-in-the-catalog.md) | Citizen assistant: the catalog is its only knowledge, suggested codes are checked, keyword rules as fallback |
| [0021](docs/adr/0021-load-tests-with-k6.md) | k6 load tests with a Grafana dashboard; the first run found a lock held during BCrypt and an HTTP call |
| [0022](docs/adr/0022-contract-tests-as-shared-json-files.md) | Contract tests between services: shared JSON files in `contracts/`, verified by consumer and provider tests, no Pact |
| [0023](docs/adr/0023-citizen-data-export-and-erasure.md) | GDPR: each service exports its own part; erasure deletes drafts, keeps submitted requests, then Keycloak deletes the login |
| [0024](docs/adr/0024-supporting-issue-reports-instead-of-duplicates.md) | Duplicate issue reports: show open reports within 30 m, let citizens support one; no merge |
| [0025](docs/adr/0025-metrics-and-alerts.md) | Prometheus metrics on a separate port, business gauges, alerts e-mailed by Alertmanager, a Grafana dashboard |
| [0026](docs/adr/0026-live-updates-with-server-sent-events.md) | Live updates over SSE (fetch + bearer token), pages reload what changed |
| [0027](docs/adr/0027-form-auto-fill-from-an-identity-card.md) | Form auto-fill from an identity card (OCR + rules, nothing stored), forms opt in by field names |
| [0028](docs/adr/0028-a-copilot-for-clerks.md) | Copilot for clerks: rules find the points to check, Claude only writes the summary and the draft message |
| [0029](docs/adr/0029-counter-appointments.md) | Counter appointments: computed slots, a partial unique index rules out double booking |
| [0030](docs/adr/0030-signed-certificates.md) | Signed certificates: CMS PDF signature with PDFsharp 6.2 (MIT), key from the environment or temporary |
| [0031](docs/adr/0031-transparency-open-data-and-audit-anchors.md) | Transparency: open data and daily anchors of the audit chain |
| [0032](docs/adr/0032-process-analytics.md) | Process analytics: phases derived from case events, medians per phase for heads |
| [0033](docs/adr/0033-installable-web-app.md) | Installable web app: a service worker that caches only the shell and public data |
| [0034](docs/adr/0034-supply-chain-checks.md) | Supply chain: CycloneDX SBOM and Trivy scan per image, weekly CI run |
| [0035](docs/adr/0035-resilience-test.md) | Resilience test: a broker outage during submissions loses no event, checked end to end |
| [0036](docs/adr/0036-security-review-and-hardening.md) | Security review: input bounded before expensive work, deny by default, real client addresses behind the ingress |

ADRs 0001-0003, 0006 and 0007 cover the repository layout, Keycloak, document storage and the license.
</details>

## Quality

| Suite | What it covers | Tests |
|---|---|---|
| case-service | API, workflow, audit chain, outbox, SLA, appointments, concurrency, against real PostgreSQL and RabbitMQ (Testcontainers) | 96 |
| document-service | uploads, file signatures, OCR, PDF limits, pre-check, certificates, dossiers, on PostgreSQL and MinIO | 139 |
| notification-service | recipients and texts, idempotent consumption, e-mail retries, live streams | 34 |
| frontend | components, dynamic forms, validation, routing by role, offline behaviour (Vitest) | 85 |
| end to end | citizen → clerk → certificate journey through the real services, public pages, WCAG 2.2 AA on every page (Playwright + axe) | 18 |

- **Load**: 50 visitors browse at 77 requests a second with a p95 under 110 ms, and 5 submissions a second complete
  with a p95 of 0.45 s, on an 8 GB laptop ([loadtest](loadtest/README.md)).
- **CI** (GitHub Actions): runs every suite a change touches, builds the four images with an SBOM, fails on fixable
  HIGH/CRITICAL vulnerabilities (Trivy), lints the Helm chart, validates Terraform, runs the end-to-end suite and
  an OWASP ZAP scan against the whole application, and repeats the image checks weekly.
- **Contracts**: every call between services is a JSON file in [contracts/](contracts), checked by a consumer test
  (the real HTTP client) and a provider test (the real endpoint).

## Security and privacy

- Roles and departments come only from Keycloak tokens. Every API checks them, the .NET services deny by default,
  and a resource that belongs to someone else answers 404.
- Input is bounded before expensive work: form patterns, PDF decoding, image sizes, upload counts and rate limits.
- Public pages reveal as little as possible: initials only, the same answer for "unknown" and "wrong code", and
  attempt limits per client.
- The AI receives redacted text only. Personal numbers are stored as HMAC fingerprints, and events that carry a name
  are deleted a week after delivery.
- The web app sends a strict Content-Security-Policy (no inline scripts or styles). The end-to-end tests fail on any violation.
- Secrets live only in `.env` (git-ignored) or in Kubernetes Secrets created by Terraform. Containers run as non-root
  users under the `restricted` Pod Security Standard.

## Running it

Prerequisite: Docker Desktop. Copy the settings file once and change the passwords:

```powershell
Copy-Item .env.example .env
```

**The quickest look: the demo** on http://localhost:8088, with a button per role on the home page (no JDK, .NET or Node needed):

```powershell
docker compose -f docker-compose.yml -f docker-compose.demo.yml --profile app up -d --build --wait
docker compose -f docker-compose.yml -f docker-compose.demo.yml --profile app --profile seed run --rm demo-seed   # first time only
docker compose -f docker-compose.yml -f docker-compose.demo.yml --profile app down                               # when done; data is kept
```

Later starts need only the first line, without `--build`. Add `-v` to `down` to start again from empty.

**Everything in Docker, development ports** (no JDK, .NET or Node needed):

```powershell
docker compose --profile app up -d --build --wait     # infrastructure + the four application images
.\scripts\seed-demo.ps1                                # optional: requests in every state, all departments
```

Then open http://localhost:5180. Demo users have the password `DEMO_USER_PASSWORD` from `.env`:

| User | Role |
|---|---|
| `citizen.ion`, `citizen.maria` | citizens |
| `clerk.taxe`, `clerk.urbanism`, `clerk.lucrari` | clerks of the three departments |
| `head.urbanism` | head of department |
| `admin` | administrator (request types, audit) |
| `employer.nordic` | a fictional employer (hiring dossiers) |

**Other ways to run it**
- **Development**: `docker compose up -d` for the infrastructure, then each service from its folder
  (`.\mvnw.cmd spring-boot:run`, `dotnet run`, `npm run dev`). [CLAUDE.md](CLAUDE.md) lists every command.
- **Kubernetes**: `.\scripts\k8s-up.ps1 -Tracing` builds the images, creates a k3d cluster and deploys with Terraform
  and Helm (http://civicdesk.localhost:8090).
- **Public demo**: one server with HTTPS, demo accounts on the home page and a nightly reset. It also runs locally on
  http://localhost:8088. See [infra/demo](infra/demo/README.md).

| Tool | URL |
|---|---|
| E-mails (Mailpit) | http://localhost:8025 |
| Traces (Jaeger, `--profile observability`) | http://localhost:16686 |
| Dashboards (Grafana, `--profile monitoring`) | http://localhost:3000 |

## License

Copyright (c) 2026 Daniel Ureche. All rights reserved.

This repository is published for portfolio viewing only. No license is granted to copy, modify,
distribute or reuse any part of it without prior written permission. See [LICENSE](LICENSE).
