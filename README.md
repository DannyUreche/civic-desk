# CivicDesk

A digital public-services portal for a Romanian city hall.

- **Citizens** submit requests online, pay a (simulated) fee, upload documents and track their case.
- **Clerks** process requests through a BPMN workflow, assisted by an AI document pre-check
  (human in the loop – the AI never decides alone).
- **Approved requests** produce a PDF certificate with a QR code that anyone can verify on a public page.

> Status: work in progress.
> - Phase 1 done: infrastructure, Keycloak login for every role, service skeletons with health checks, CI.
> - Phase 2 done: request types as data with an admin editor, dynamic forms, document uploads to MinIO,
>   simulated payment, registration numbers, "my requests" and the case timeline.
> - Phase 3 done: Flowable workflow, clerk work lists, requests for more information, head-of-department
>   approval with the four-eyes rule, tamper-evident audit log, SLA tracking.
> - Phase 4 done: case events through a transactional outbox and RabbitMQ, a notification service with
>   in-app notifications (bell + inbox) and bilingual emails (Mailpit locally), with retries and a
>   dead-letter queue.
> - Phase 5 done: advisory document pre-check - OCR (Tesseract) or PDF text, deterministic checks (CNP,
>   expiry, names) and document classification with Claude on redacted text (local rules without a key).
> - Phase 6 done: PDF certificates with a QR code and public verification (file hash checked in the
>   browser), public status tracking with the access code, demo data script (`scripts/seed-demo.ps1`).
> - Phase 7 done: container images, Kubernetes deployment (Helm chart, Terraform, local k3d cluster) and
>   distributed tracing with OpenTelemetry across services and RabbitMQ (Jaeger UI).

## Architecture (overview)

| Component | Stack |
|---|---|
| case-service | Java 21, Spring Boot, Spring Security (OAuth2 resource server), Flowable, PostgreSQL, Flyway |
| document-service | .NET 10, ASP.NET Core minimal APIs, MinIO, Tesseract OCR, pluggable LLM, QuestPDF |
| notification-service | .NET 10, RabbitMQ consumer, email (Mailpit locally) + in-app notifications |
| frontend | React, TypeScript (strict), Vite, Tailwind, OIDC (Keycloak, PKCE) |
| infrastructure | PostgreSQL, Keycloak, RabbitMQ, MinIO, Mailpit (docker compose) |
| deployment | Docker images, Helm, Terraform, k3d (Kubernetes); OpenTelemetry tracing with Jaeger |

## Getting started

Prerequisites: Docker Desktop, JDK 21+, .NET 10 SDK, Node 22+.

```powershell
Copy-Item .env.example .env          # then change the passwords in .env
docker compose up -d                 # Postgres, Keycloak, RabbitMQ, MinIO, Mailpit

. .\scripts\set-java.ps1
cd services\case-service; .\mvnw.cmd spring-boot:run      # http://localhost:8081
cd frontend; npm install; npm run dev                     # http://localhost:5180
```

Log in with one of the demo users (`citizen.ion`, `clerk.urbanism`, `head.urbanism`, `admin`, ...)
using the `DEMO_USER_PASSWORD` from your `.env`.

| Tool | URL |
|---|---|
| Web app | http://localhost:5180 |
| Keycloak admin | http://localhost:8180 |
| RabbitMQ UI | http://localhost:15672 |
| MinIO console | http://localhost:9001 |
| Mailpit (emails) | http://localhost:8025 |

### On Kubernetes (k3d)

With docker compose running and `k3d`, `helm` and `terraform` installed
(`winget install k3d.k3d Helm.Helm Hashicorp.Terraform`):

```powershell
.\scripts\k8s-up.ps1      # builds the images, creates the cluster, deploys with Terraform + Helm
```

The web app is then at http://civicdesk.localhost:8090. Traces: start Jaeger with
`docker compose --profile observability up -d jaeger`, add `-Tracing`, open http://localhost:16686.

See [CLAUDE.md](CLAUDE.md) for all commands and conventions, and [docs/adr](docs/adr) for design decisions.

## License

Copyright (c) 2026 Daniel Ureche. All rights reserved.

This repository is published for portfolio viewing only. No license is granted to copy, modify,
distribute or reuse any part of it without prior written permission. See [LICENSE](LICENSE).
