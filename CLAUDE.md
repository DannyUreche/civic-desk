# CLAUDE.md

Guidance for working in the CivicDesk repository.

## Project

CivicDesk is a digital public-services portal for a Romanian city hall (portfolio project).
Citizens submit requests, clerks process them through a BPMN workflow helped by an AI document
pre-check, approved requests produce a verifiable PDF certificate with a QR code.

## Working rules

- Chat with the owner in Romanian; **all code, comments, commits and docs in English**.
- Small, logical commits using Conventional Commits (`feat:`, `fix:`, `chore:`, `docs:`, `test:`, `ci:`, `refactor:`).
- **No AI attribution**: never add `Co-Authored-By` or any Claude/AI trailer to commits or PRs.
- **Never run `git push`** – the owner pushes from VS Code.
- **Never commit secrets**: real values live in `.env` (git-ignored); only `.env.example` is committed.
- Work proceeds in phases; stop after each phase for review.
- Record important decisions as ADRs in `docs/adr/` (see `docs/adr/0000-template.md`).
- The code is proprietary (`LICENSE`, ADR 0007): never add an open-source license or license headers from other projects.

## Layout

| Path | What |
|---|---|
| `services/case-service` | Java 21, Spring Boot, Flowable, PostgreSQL, Flyway (port 8081) |
| `services/document-service` | .NET 10 minimal API, MinIO, OCR, AI pre-check, PDF (port 8082) |
| `services/notification-service` | .NET 10, RabbitMQ consumer, email + in-app notifications (port 8083) |
| `frontend` | React + TypeScript (strict) + Vite + Tailwind, OIDC with Keycloak (port 5180) |
| `infra/docker` | Files mounted by `docker-compose.yml` (Keycloak realm, Postgres init) |
| `infra/helm/civicdesk` | Helm chart of the four application components (ADR 0016) |
| `infra/terraform` | Namespace, credentials Secret and Helm release (providers `kubernetes`, `helm`) |
| `infra/k3d` | Local k3d cluster definition (ingress on host port 8090) |
| `infra/demo` | Public demo on one server: `install.sh`, nightly `reset.sh` (ADR 0019); Caddyfile in `infra/docker/caddy` |
| `loadtest` | k6 scripts (`browse.js`, `submit.js`); Prometheus, Alertmanager and Grafana files in `infra/docker/monitoring` (ADR 0021, 0025) |
| `contracts` | HTTP contracts between services, checked on both sides (format in `contracts/README.md`, ADR 0022) |
| `scripts` | PowerShell helpers |
| `docs/adr` | Architecture Decision Records |

## Local infrastructure ports

Published on `127.0.0.1` only (`BIND_ADDRESS` in `.env`): the development passwords stay off the local network.

| Service | URL / port | Notes |
|---|---|---|
| PostgreSQL | `localhost:5442` | one DB + owner per service (`case_db`/`case_user`, ...) + `keycloak`; host port via `POSTGRES_HOST_PORT` |
| Keycloak | http://localhost:8180 | realm `civicdesk`, admin console user from `.env`; health on container port 9000 |
| RabbitMQ | `localhost:5672`, UI http://localhost:15672 | |
| MinIO | API http://localhost:9000, console http://localhost:9001 | community image `pgsty/minio`; buckets created by `minio-init` |
| Mailpit | SMTP `localhost:1025`, UI http://localhost:8025 | |
| Jaeger (optional) | UI http://localhost:16686, OTLP/HTTP `localhost:4318` | `docker compose --profile observability up -d jaeger` |
| Prometheus / Alertmanager / Grafana (optional) | http://localhost:9090, :9093, :3000 | `--profile monitoring` (or `loadtest`), ADR 0025 |

## Keycloak realm `civicdesk`

Imported on first start from `infra/docker/keycloak/civicdesk-realm.json` (skipped if the realm
already exists: to re-import, `docker compose down -v` or delete the realm in the admin console).

- Realm roles: `CITIZEN`, `CLERK`, `HEAD_OF_DEPARTMENT`, `ADMIN`, `EMPLOYER` (claim `realm_access.roles`).
- Departments are groups under `/departments` (`TAX`, `URBANISM`, `PUBLIC_WORKS`), exposed in the
  `departments` token claim.
- Access tokens carry `aud: case-service`, `document-service` and `notification-service` (audience mappers).
- Clients: `civicdesk-frontend` (public, Authorization Code + PKCE S256),
  `civicdesk-dev-cli` (public, password grant – local testing only).
- Registration is open, with a password policy (8 to 128 characters, not the username or e-mail). It is
  checked on import too: `DEMO_USER_PASSWORD` and `DEMO_ADMIN_PASSWORD` need at least 8 characters.
- Demo users (password = `DEMO_USER_PASSWORD` from `.env`, never committed):

| Username | Roles | Department |
|---|---|---|
| `citizen.ion` | CITIZEN | – |
| `citizen.maria` | CITIZEN | – |
| `clerk.taxe` | CLERK | TAX |
| `clerk.urbanism` | CLERK | URBANISM |
| `clerk.lucrari` | CLERK | PUBLIC_WORKS |
| `head.urbanism` | CLERK, HEAD_OF_DEPARTMENT | URBANISM |
| `admin` | ADMIN | – |
| `employer.nordic` | EMPLOYER | – (fictional company) |

Get a token from PowerShell (local testing):

```powershell
$t = Invoke-RestMethod -Method Post http://localhost:8180/realms/civicdesk/protocol/openid-connect/token `
  -Body @{ grant_type='password'; client_id='civicdesk-dev-cli'; username='citizen.ion'; password='<DEMO_USER_PASSWORD>' }
$t.access_token
```

## Local resources

The machine has 8 GB RAM: Keycloak is capped (`-Xmx512m`, `mem_limit: 900m`). Stop containers of
other projects while working on CivicDesk.

## Commands (PowerShell)

```powershell
# First time: create your local env file
Copy-Item .env.example .env

# Infrastructure
docker compose up -d
docker compose ps
docker compose down          # add -v to wipe data

# The whole application from its images (no JDK/.NET/Node needed; same ports as development mode)
docker compose --profile app up -d --build --wait

# Demo data (services must be running): requests in every state for all three departments, certificates,
# notifications, hiring dossiers. Creates roles/users missing from an older realm import (clerk.lucrari,
# EMPLOYER + employer.nordic) via the admin API. -DossiersOnly seeds just the dossiers.
.\scripts\seed-demo.ps1
```

### Monitoring (Prometheus, ADR 0025)

```powershell
docker compose --profile app --profile monitoring up -d   # Grafana http://localhost:3000 ("CivicDesk services")
```

- Metrics are on a separate port, never behind Caddy or the ingress: case-service `:9081/metrics` (the actuator, so
  `/health` moved there too: `MANAGEMENT_PORT`), document-service `:9082/metrics`, notification-service `:9083/metrics`
  (`METRICS_PORT`, 0 = off; the test factories set 0). Prometheus scrapes the compose service names, so the services
  must run with `--profile app`. RabbitMQ queue depth comes from its `rabbitmq_prometheus` plugin (`:15692`).
- Business metrics: `CaseMetrics` (gauges read from the database, cached 10 s), `AppMetrics` in each .NET service
  (prometheus-net counters with explicit `civicdesk_*_total` names; the .NET meters are exported meter-prefixed, e.g.
  `microsoft_aspnetcore_hosting_http_server_request_duration`). Never put a case id or a person in a label.
- Alerts: `infra/docker/monitoring/alerts.yml` (check with `promtool check rules`); Alertmanager mails them to
  `operations@civicdesk.local` in Mailpit. In MockMvc tests the actuator stays on the main port (`IntegrationTest`).

### Load tests (k6, ADR 0021)

```powershell
docker compose --profile app --profile loadtest up -d prometheus grafana    # Grafana http://localhost:3000
docker compose --profile app --profile loadtest run --rm k6 run --tag testid=x /loadtest/submit.js
```

- Run from PowerShell (Git Bash rewrites `/loadtest/...`). Tokens are fetched once in `setup()`: parallel logins
  to one account trip Keycloak's brute-force guard. `submit.js` creates real requests.
- Submit path: slow work (BCrypt, HTTP calls) runs outside any transaction, so it holds no pooled connection; the
  final transaction checks the draft again and takes `registrationNumbers.next()` last: the counter row stays locked
  until commit (ADR 0005), so anything after it serializes every submission. The info response works the same way.

### Kubernetes (k3d, ADR 0016)

```powershell
# Needs docker compose up and: winget install k3d.k3d Helm.Helm Hashicorp.Terraform
.\scripts\k8s-up.ps1 [-Tracing]   # build images (tag = commit), create cluster, import, terraform apply
kubectl -n civicdesk get pods
.\scripts\k8s-down.ps1            # delete the cluster and the local Terraform state
```

- Only the application runs in the cluster; Postgres, RabbitMQ, MinIO, Keycloak and Mailpit stay in
  docker compose and are reached at `host.k3d.internal` (Docker Desktop's host address, which also reaches ports
  bound to 127.0.0.1; with Docker on Linux it is the network gateway: set `BIND_ADDRESS=0.0.0.0`). Web app: http://civicdesk.localhost:8090, APIs on
  `case.`, `documents.`, `notifications.civicdesk.localhost:8090` (one Traefik host each). Browsers and
  curl resolve `*.localhost`; Windows PowerShell 5.1 does not (hosts-file entries needed for scripts).
- Tokens keep the issuer `http://localhost:8180/...`; pods read keys from `host.k3d.internal:8180`
  (`SPRING_SECURITY_OAUTH2_RESOURCESERVER_JWT_JWKSETURI`, .NET `Auth__MetadataAddress`).
- Credentials: Terraform creates the `civicdesk-secrets` Secret from `TF_VAR_*` that the script reads
  from `.env`; the chart only references it. Terraform state is local and git-ignored (it holds secrets).
- Supply chain (ADR 0034): CI writes a CycloneDX SBOM per image and fails on fixable HIGH/CRITICAL vulnerabilities (Trivy;
  accepted ones in `.trivyignore`); CI also runs weekly. Runtime stages upgrade OS packages; case-service pins
  `rabbit-amqp-client.version`. Local scan: `docker run --rm -v /var/run/docker.sock:/var/run/docker.sock aquasec/trivy image <image>`.
- Images: multi-stage Dockerfiles, non-root numeric users (namespace enforces Pod Security `restricted`).
  The .NET images build from the repository root (`docker build -f services/<svc>/Dockerfile .`) for the
  shared `.editorconfig`; document-service links Ubuntu's Tesseract/Leptonica for OCR.
- The frontend image reads its URLs at start-up: nginx serves `/config.js` from environment variables
  (`frontend/nginx/default.conf.template`); `src/config.ts` prefers it over `VITE_*`.

### Public demo (ADR 0019)

```powershell
# Locally on http://localhost:8088 (own Compose project civicdesk-demo; stop the dev stack first)
docker compose -f docker-compose.yml -f docker-compose.demo.yml --profile app up -d --build --wait
docker compose -f docker-compose.yml -f docker-compose.demo.yml --profile app --profile seed run --rm demo-seed
```

- Only Caddy publishes ports (8088/8443 locally, 80/443 on a server). It routes `/realms`, `/resources`
  (Keycloak; never the admin console, `master` or the account console), `/case-api`, `/document-api`,
  `/notification-api` (prefix stripped) and the web app, all on one origin.
- Keycloak runs `start` with `KC_HOSTNAME=${DEMO_PUBLIC_URL}`; the realm lists `${DEMO_PUBLIC_URL}` in the
  frontend client's redirect URIs, and `admin` has `${DEMO_ADMIN_PASSWORD}` (defaults to `DEMO_USER_PASSWORD`).
- The frontend shows the demo accounts panel and banner only when `DEMO_PUBLIC_PASSWORD` is set
  (`config.demoPassword`, runtime only). `ANTHROPIC_API_KEY` is forced empty.
- `seed-demo.ps1` is portable (Windows PowerShell 5.1 and pwsh on Linux); in the demo it runs in the
  `demo-seed` container against the internal URLs. There `-SharedDemoAccounts` switches off the Keycloak
  actions a visitor could start with `kc_action` on a shared account (password, OTP, passkeys, profile).
- Server: `infra/demo/install.sh [host]` (default `civicdesk.<ip>.sslip.io`) writes `.env` with random secrets
  and installs a cron job running `infra/demo/reset.sh` at 03:00 (wipes data volumes, keeps Caddy's certificates).

### case-service (Java 21, Spring Boot 4.0.x, Maven wrapper)

```powershell
. .\scripts\set-java.ps1                 # JAVA_HOME for this session only (no global JDK needed)
cd services\case-service
.\mvnw.cmd verify                        # build + tests (Testcontainers starts its own Postgres: Docker must run)
.\mvnw.cmd spring-boot:run               # http://localhost:8081 (reads secrets from ../../.env)
```

- Endpoints: `GET /health` (management port 9081, with `/metrics`), `GET /api/public/request-types[/{code}]` (public); `GET /api/me`;
  `/api/admin/request-types` (ADMIN: GET, POST, PUT with `version`); `/api/cases` (CITIZEN: create draft,
  list, get, `PUT /{id}/form-data`, `POST /{id}/payment` simulated, `POST /{id}/submit`).
- Request types are data (ADR 0004): form schema and required documents are JSONB, validated by
  `SchemaDefinitionValidator` on save and `FormDataValidator` on submit. Lengths are checked before any pattern
  (e-mail at most 254 characters, phone 32); an administrator's pattern is compiled once and may read one million
  characters per value, then the value fails with `PATTERN` (ADR 0036).
- Registration numbers `CD-YYYY-NNNNNN` come from a gapless counter row locked in the submit
  transaction (ADR 0005); the 8-character access code is shown once and stored as a BCrypt hash.
- Calls document-service with the citizen's own token (`DOCUMENT_SERVICE_URL`, default :8082).
- Workflow (ADR 0008): Flowable 8 embedded, one BPMN process `civicCase`
  (`src/main/resources/processes/civic-case.bpmn20.xml`) for every request type; `requires_approval`
  adds the head-of-department step. Only `CaseWorkflow` talks to the engine; the case status lives in
  `civic_case` and changes through `CaseFile` methods in the same transaction as the task.
- Back office: `/api/back-office/cases` (CLERK, HEAD_OF_DEPARTMENT; only cases of the token's
  `departments`): list `?scope=UNASSIGNED|MINE|APPROVALS|ALL`, get, `claim`, `release`, `request-info`,
  `decision` (APPROVE/REJECT, reason required to reject), `approval` (CONFIRM/RETURN, heads only,
  never their own proposal). Citizens answer with `POST /api/cases/{id}/info-response`.
- Audit (ADR 0009): `audit_log` is append-only (triggers) and hash-chained; write through
  `AuditLog.append` inside the business transaction. `/api/admin/audit` and `/api/admin/audit/verify`.
- Statistics: `GET /api/public/stats` (totals for the home page, no personal data) and `GET /api/back-office/stats`
  (clerk dashboard, token's departments only; submissions per day for 14 days), `StatsService` (plain SQL).
  The public totals, the issue map and the open data are cached `civicdesk.public-cache-ttl` (30 s; tests: 0) by
  `PublicCache`.
  `GET /api/public/issue-map`: submitted public issue reports of the last year (category, coordinates rounded to
  4 decimals, solved or not, date, citizens it stands for); never the description, address, number or reporter.
- Process analytics (ADR 0032, `analytics/ProcessAnalytics`): `GET /api/back-office/analytics?days=30|90|365` (heads only,
  SecurityConfig); phases (PRE_CHECK, QUEUE, CLERK, CITIZEN, APPROVAL) derived from `case_event` with `lead()`. Page `/analytics`.
- Transparency (ADR 0031, package `transparency`): `GET /api/public/open-data/requests.{csv,json}` (per month, department
  and service; counts and durations only), `GET /api/public/audit-anchors` (`AuditAnchors`, hourly, one row per finished
  day in append-only `audit_anchor`); `/api/admin/audit/verify` also reports `firstBrokenAnchor`. Page `/transparency`.
- Duplicate issue reports (ADR 0024, `IssueReportService`): `GET /api/cases/nearby-issues?lat&lng&category` lists open
  reports of the same category within 30 m (haversine in SQL); `POST /api/cases/{id}/support` adds the citizen to
  `issue_support` instead of a new report (409 `OWN_REPORT`); `GET /api/back-office/cases/{id}/nearby-issues` gives the
  clerk the supporters and similar reports. Duplicates filed anyway are rejected with a reason; there is no merge.
- Data rights (ADR 0023): every service has `GET /api/me/export` (its part of the token user's data; the account
  page merges the three into one JSON file). `POST /api/me/erasure` (case-service, citizens only; 409 `STAFF_ACCOUNT`,
  or `ERASURE_DISABLED` when `ACCOUNT_ERASURE_ENABLED=false`, as in the demo) deletes drafts, keeps submitted
  requests, audits `ACCOUNT_ERASED` and publishes `account.erased`; document-service and notification-service
  delete their part. Migration V8 lets `case_event` rows of DRAFT cases be deleted, nothing else. The frontend
  then sends the user to Keycloak with `kc_action=delete_account` (realm action enabled, CITIZEN includes
  `account/delete-account`; `seed-demo.ps1` adds both to older imports, `-DisableAccountDeletion` in the demo).
- Counter appointments (ADR 0029, package `appointment`): `GET /api/public/appointments/days` (open days; the page never
  computes holidays itself), `GET /api/public/appointments/slots?department&date`,
  `/api/appointments` (CITIZEN: book, list, `POST /{id}/cancel`; max 3 upcoming, one booking per citizen at a time
  through an advisory lock), `GET /api/back-office/appointments?date`.
  Slots are computed (`AppointmentSchedule`: working days minus `PublicHolidays`, 09:00-16:00 Romanian time, 1 h to
  30 days ahead, `civicdesk.appointments.desks` per department); a partial unique index makes double booking impossible
  (`SLOT_FULL`, `ALREADY_BOOKED`). Frontend: `/appointments` (citizen), `/counter` (clerks).
- Public tracking (ADR 0014): `POST /api/public/cases/track` {registrationNumber, accessCode}, no token;
  same 404 for unknown number and wrong code, attempts limited per client (IPv6 per /64) and per number
  (`AttemptLimiter`, in memory and bounded: expired keys dropped, at most 100 000 keys, then new clients and numbers
  are refused, so it fails closed; malformed numbers are answered 404 without a key), 429 `TOO_MANY_ATTEMPTS`.
  Shows status and citizen-visible steps only.
- SLA (ADR 0010): `SlaMonitor` runs every `SLA_CHECK_INTERVAL` (default `PT1M`); the clock pauses in
  NEEDS_INFO. Tests disable scheduling (`civicdesk.scheduling.enabled=false`) and call it directly.
- Events (ADR 0011): `CaseHistory` writes each case event to `outbox_event` in the business
  transaction (`OutboxWriter`); `OutboxPublisher` (every `OUTBOX_PUBLISH_INTERVAL`, default `PT2S`)
  publishes them with publisher confirms to the topic exchange `civicdesk.events`, routing key
  `case.<event>` (e.g. `case.info_requested`). Delivery is at-least-once: consumers must be idempotent.
  Published events are deleted after `OUTBOX_RETENTION` (default `P7D`, checked hourly): they carry the applicant's
  name and e-mail address. Account erasure deletes the events of the drafts it deletes.
- Tracing (ADR 0015): `spring-boot-starter-opentelemetry`; spans always created and propagated, exported
  over OTLP/HTTP only with `TRACING_ENABLED=true` (`OTEL_EXPORTER_OTLP_ENDPOINT`, default :4318).
  `OutboxWriter` stores the request's `traceparent` (V7) and `OutboxPublisher` sends it as a message header.
  Health probes and scheduled jobs are not traced (`TracingConfig`).
- Flyway migrations are immutable once run: to change one locally, add a new migration (or reset the
  database with `docker compose down -v`).
- Spring Boot stays on 4.0.x because Flowable 8 is built against it.
- Migrations: `src/main/resources/db/migration` (Flyway, `V<n>__description.sql`); Hibernate only validates.

### document-service / notification-service (.NET 10)

```powershell
cd services\document-service             # or services\notification-service
dotnet test
dotnet run --project src\DocumentService.Api   # :8082 (notification-service: :8083)
```

- Tracing (ADR 0015): `Observability/Tracing.cs`, enabled by `TRACING_ENABLED=true`; RabbitMQ.Client 7
  continues the publisher's trace from the `traceparent` header (source `RabbitMQ.Client.Subscriber`).
- In Development the services read the repository `.env` (`Configuration/DotEnv.cs`); the connection
  string and MinIO keys are built from it, never stored in `appsettings.json`.
- Both .NET services deny by default (ADR 0036): the fallback policy needs a signed-in user, so `/health` and every
  `/api/public` endpoint say `.AllowAnonymous()` (`AuthorizationTests` checks exactly those do). JwtBearer accepts a
  token one minute past its expiry at most (`ClockSkew`, as case-service).
- Catch filters that must not swallow shutdown use `when (!ct.IsCancellationRequested)`, never
  `when (ex is not OperationCanceledException)`: an HTTP timeout (Anthropic SDK, HttpClient) is an
  OperationCanceledException too. Consumers retry a failing handler after 1, 5 and 15 s (`Retry`) before
  dead-lettering; unreadable messages go to the dead-letter queue at once.
- document-service (ADR 0006): `/api/documents` (CITIZEN) upload / list by case / download / delete /
  lock. File type is detected from magic bytes, the SHA-256 is stored, files go to MinIO bucket
  `civicdesk-documents`. Ownership and upload rules are checked by calling case-service with the
  forwarded token; documents are locked when the case is submitted. Staff read documents through
  `/api/staff/documents` (CLERK, HEAD_OF_DEPARTMENT); access is decided by case-service. A case holds at most
  20 unlocked documents and 40 in all (`TOO_MANY_DOCUMENTS`; the citizen can call `/lock` too); case documents and dossier files share 30 uploads per user and minute, and
  every rate limit answers 429 `TOO_MANY_REQUESTS`. Certificate PDFs are stored under their own id.
- EF Core migrations (document-service), with the local tool:
  `dotnet tool restore; dotnet ef migrations add <Name> --project src\DocumentService.Api --output-dir Documents\Migrations`.
  They are applied on startup (`Database:MigrateOnStartup`).
- Pre-check (ADR 0013, document-service): consumes `case.submitted` (queue
  `document-service.case-submitted`) and analyzes each document once: PDF text (PdfPig) or OCR
  (Tesseract; `ron`/`eng` data downloaded by the build into `services/document-service/tessdata`, git-ignored),
  deterministic checks (`FieldExtractor`: CNP checksum, numbers, expiry, name), then classification:
  Claude (`claude-opus-5-5`, redacted text only) when `ANTHROPIC_API_KEY` is set, else `HeuristicClassifier`.
  Images over 20 megapixels or 16 384 px a side are not decoded (`ImageSize` reads the PNG/JPEG header first); PDFs
  are read to 20 pages, two at a time, and may decode to 8 MB (`PdfDecodeBudget` measures Flate, LZW and run-length
  streams before PdfPig inflates them; past the budget a PDF is unreadable), and text is cut at 100 000 characters
  (`TextExtractor`).
  Advisory only: it never changes the case. Text is not stored; numbers only as HMAC fingerprints
  (`PRECHECK_HASH_KEY`, required). Report: `GET /api/staff/documents/pre-check?caseId=` (compared with the
  form at read time). The real-OCR test runs on Windows only (`WindowsOnlyFact`).
- Certificates (ADR 0014, document-service): `case.approved` (queue `document-service.case-approved`) issues
  one PDF per case (QuestPDF + QRCoder, fictional issuer and a "no legal value" notice), stored in MinIO
  with its SHA-256. Citizen: `GET /api/certificates?caseId=`, `GET /api/certificates/{id}/content`. Public,
  rate limited: `GET /api/public/certificates/{code}` (initials only). PDFs are signed (ADR 0030, `CertificateSigner`, PDFsharp
  pinned to 6.2.x: 6.5 is AGPL) with `CERTIFICATE_SIGNING_KEY`/`_PASSWORD` or a temporary key; signer shown on `/verify`,
  PEM at `/api/public/certificates/signing-certificate`. Consumers share `Messaging/CaseEventConsumer`.
- Dossiers (ADR 0018, document-service, `Dossiers/`): an `EMPLOYER` lists the documents it needs (kind + rules:
  issued within N months, valid, max pages, candidate's name); citizens apply and upload one file per requirement.
  `DossierChecker` checks each file on upload (text/OCR, kind via `IDossierClassifier` = Claude or keyword rules,
  rules in code) and stores findings as codes (`TOO_OLD`, `EXPIRED`, `WRONG_KIND`...), translated by the UI.
  Advisory: only a missing required document blocks submit. Employers see applications only once submitted.
  API: `/api/public/dossiers[/{code}]`, `/api/employer/dossiers[/{id}[/publish|/close|/applications]]`,
  `/api/employer/applications/{id}`, `/api/dossier-applications[/{id}[/files|/submit]]`. Tables `dossier*`.
- Auto-fill (ADR 0027, `Autofill/`): `POST /api/documents/read-id` (CITIZEN, 10/min) reads an identity card with
  `TextExtractor` + `IdCardReader` (names, CNP with checksum, birth date from the CNP, address, expiry) and stores
  nothing. The wizard offers it when the form has a field named `cnp`, `address`, `firstName`, `lastName` or `fullName`
  (`forms/idCardFields.ts`); only empty fields are filled.
- Copilot (ADR 0028, `Copilot/`): `GET /api/staff/copilot?caseId=&language=` (staff) lists what to check, found by rules
  (missing required documents, pending pre-check, pre-check warnings); `ClaudeCopilotWriter` adds a summary and a draft
  message (form digits masked) when a key is set, else `RulesCopilotWriter` returns none and `CopilotPanel` words them.
  The draft only fills the request-information box.
- Citizen assistant (ADR 0020, document-service, `Assistant/`): `POST /api/public/assistant` {question (max 500),
  language} -> {answer, services, source}; anonymous, 10/min per client. Grounded in the catalog read from case-service
  on each call. `ClaudeAssistant` (JSON schema, codes filtered against the catalog) when a key is set, else and on
  any failure `KeywordAssistant` (codes only, `answer: null`; the UI words the reply).
- notification-service (ADR 0012): consumes `case.#` (and `account.erased`, ADR 0023) from its own queue
  `notification-service.case-events` (manual ack; failures go to `notification-service.case-events.dlq`).
  `processed_event` makes redeliveries harmless. `NotificationComposer` decides recipients and the
  bilingual texts; `EmailDispatcher` sends pending emails over SMTP (Mailpit) with backoff, up to 5
  attempts, each claimed with a row lock (`FOR UPDATE SKIP LOCKED`) so instances never send one twice. API (any role): `GET /api/notifications[?unreadOnly=true]`, `GET /api/notifications/unread-count`,
  `POST /api/notifications/{id}/read`, `POST /api/notifications/read-all` (idempotent, also concurrently). Live (ADR 0026): `GET /api/live` is a
  Server-Sent Events stream of the user's new notifications (ids only; `LiveFeed`, published after commit, per instance),
  read with fetch + Authorization header; it ends when the token expires (a token already past it gets 401), and a user
  holds at most 10 streams (429). Frontend: `LiveUpdates` (one connection per tab, toast; waits before reconnecting
  when a stream ends within 5 s), pages call `useLiveReload(caseId, reload)`;
  the bell polls only every 5 minutes as a fallback. Never wait for `networkidle` in Playwright: the stream stays open. A notification addressed to a
  department + role is visible to users with both; read state is per user. Migrations live in
  `Notifications\Migrations`.

### frontend (React + Vite)

```powershell
cd frontend
npm install
npm run dev        # http://localhost:5180 (port fixed: it is registered in Keycloak)
npm test           # Vitest
npm run lint       # oxlint
npm run build      # type-check + production build
npm run e2e        # Playwright against a running app (docker compose --profile app), ADR 0017
```

- `frontend/.env.example` lists `VITE_*` settings (Keycloak, case-service and document-service URLs).
- Pages: `/services` (public catalog with the assistant, `ServiceAssistant`), `/track` (public status with access code), `/verify[/:code]`
  (public certificate check; the PDF hash is computed in the browser), `/dossiers[/:code]` (public jobs, ADR 0018),
  `/citizen` (my requests and job applications), `/citizen/dossiers/:id` (application with the agent's verdicts),
  `/employer` (dossier list, editor, candidates), `/citizen/new/:code` (wizard: details,
  documents, payment, review), `/citizen/cases/:id` (answers NEEDS_INFO), `/back-office` (work lists),
  `/back-office/cases/:id` (review, actions and the document pre-check panel), `/notifications` (inbox; bell in the header), `/admin` (request-type editor), `/admin/audit`.
- Login: every login button calls `signinRedirect({ state: currentPath() })`; the sign-in callback (`oidcConfig.ts`)
  goes back to that path through `returnPath` (a path of this site only, anything else goes home).
- Resilience (ADR 0035): `E2E_CHAOS=1 npx playwright test e2e/resilience.spec.ts` stops RabbitMQ with docker compose,
  submits requests, starts it again and expects each notification and pre-check exactly once (CI runs it after e2e).
- End-to-end tests (`e2e/`, not part of `npm test`): one serial journey (citizen -> clerk -> certificate ->
  tracking) plus public pages; login through the real Keycloak page; password from `E2E_PASSWORD` or the
  repository `.env`; texts read from `src/i18n/ro.json`. Every visited page runs axe-core (WCAG 2.2 A/AA):
  a violation fails the test. Use role/label locators.
- Accessibility (`Layout`): the document title follows the page's `h1`; focus moves to `main` after a
  navigation; the language button shows the other language's name (Label in Name).
- Look: a city hall's signage. Tokens in `src/index.css` (`brand-*` navy for text and actions, `accent-*` amber for
  focus and the main call to action, never as text on white); self-hosted fonts: Barlow Semi Condensed for headings
  (`font-display`), Atkinson Hyperlegible Next for everything read or typed. Corners by role: `rounded-control`
  (buttons, fields), `rounded-surface` (panels); panels are flat. Lists of things are ruled rows (home directory,
  service catalogue), not card grids; the home hero is the one street-name plate (`plate`). Facts about one thing go
  in `MetaList`, never joined with " · ". Shared classes `page-title`, `section-title`, `eyebrow`, `card`,
  `card-hover`, `btn-*`.
- Dark theme: class `dark` on `<html>` (`ThemeToggle`, `src/theme.ts`, applied before paint by `index.html`).
  `:root.dark` re-steps the colour variables, so pages need no `dark:` classes; panels that stay navy carry
  `navy-panel`. Chart marks use `--color-chart-1` (validated per theme).
- Motion and feedback: `page-enter`, `pop-in`, `draw-check`, `skeleton` (all off with reduced motion); loading states
  use `components/Skeleton`; numbers count up with `useCountUp` (screen readers get the final value). Ctrl+K opens
  `CommandPalette` (pages from `components/navigation.ts`, theme, language, a registration number -> `/track?number=`).
  Uploads use `FileDropZone`; a dossier upload shows `AgentSteps` (only the rules the requirement has).
- PWA (ADR 0033): `public/manifest.webmanifest`, icons in `public/icons/`, hand-written `public/sw.js` registered in
  production builds only (`src/pwa.ts`); it never caches requests with a token or non-GET; bump `VERSION` when changing it.
  Once the worker controls the page, `pwa.ts` fetches the catalogue, tracking and verification chunks at idle, so they
  open offline. `OfflineBanner` (`useOnline`) shows when offline.
- Loading: every page but the home page is a lazy chunk (`App.tsx`); `PageFrame` (in `Layout`) shows `PageSkeleton`
  while it loads and a reload message if it fails (offline, or a deploy renamed the chunks). Tests that open a lazy page
  use `findBy`. React, the router, i18next and the OIDC client form the `framework` chunk (`vite.config.ts`), cached
  across deploys. The image stores a `.gz` copy of each text file, served by nginx `gzip_static`.
- Security headers (`nginx/default.conf.template`): CSP built from the `/config.js` URLs (`script-src 'self'`,
  `style-src 'self'`: never add inline `<script>` or `style` attributes; React `style={{}}` is fine), Permissions-Policy,
  COOP. `e2e/support.ts` exports a `test` that fails on CSP violations: specs import `test`/`expect` from there.
  CI runs an OWASP ZAP baseline scan in the e2e job; accepted findings live in `.zap/rules.tsv`.
- Forms are rendered from the request-type schema (`src/forms`); client validation mirrors the server
  error codes, and every error code has a translation `errors.<CODE>`.

## Conventions

- Java packages: `ro.civicdesk.<service>`; .NET namespaces: `<Service>.Api`.
- Roles come only from the Keycloak token (`realm_access.roles`); the frontend uses them for UI only,
  the backend enforces them.
- UI text lives in `frontend/src/i18n/{ro,en}.json`; never hard-code user-facing strings. A test checks
  that both files have the same keys.
- API errors are RFC 9457 problem details with a stable `code` and, for 422, `errors: [{field, code}]`; unreadable JSON
  and missing or mistyped parameters are 400 `MALFORMED_REQUEST`;
  the frontend translates codes, it never shows server messages.
- A resource that belongs to someone else answers 404, not 403.
- Tests must not depend on manually started infrastructure (use Testcontainers / WebApplicationFactory).
- A call between services is described in `contracts/` (ADR 0022): change the JSON file with the call, and keep a consumer
  test (real HTTP client against the example) and a provider test (state set up through the API) for each interaction.
