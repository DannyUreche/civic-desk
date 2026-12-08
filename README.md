# CivicDesk

A digital public-services portal for a Romanian city hall.

- **Citizens** submit requests online, pay a (simulated) fee, upload documents and track their case.
- **Clerks** process requests through a BPMN workflow, assisted by an AI document pre-check
  (human in the loop – the AI never decides alone).
- **Approved requests** produce a PDF certificate with a QR code that anyone can verify on a public page.

> Status: work in progress – Phase 1 (skeleton, infrastructure, login).

## Architecture (overview)

| Component | Stack |
|---|---|
| case-service | Java 21, Spring Boot, Spring Security (OAuth2 resource server), Flowable, PostgreSQL, Flyway |
| document-service | .NET 10, ASP.NET Core minimal APIs, MinIO, Tesseract OCR, pluggable LLM, QuestPDF |
| notification-service | .NET 10, RabbitMQ consumer, email (Mailpit locally) + in-app notifications |
| frontend | React, TypeScript (strict), Vite, Tailwind, OIDC (Keycloak, PKCE) |
| infrastructure | PostgreSQL, Keycloak, RabbitMQ, MinIO, Mailpit (docker compose) |

## Getting started

```powershell
Copy-Item .env.example .env
docker compose up -d
```

See [CLAUDE.md](CLAUDE.md) for all commands and conventions, and [docs/adr](docs/adr) for design decisions.
