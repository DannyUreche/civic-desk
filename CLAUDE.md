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

## Layout

| Path | What |
|---|---|
| `services/case-service` | Java 21, Spring Boot, Flowable, PostgreSQL, Flyway (port 8081) |
| `services/document-service` | .NET 10 minimal API, MinIO, OCR, AI pre-check, PDF (port 8082) |
| `services/notification-service` | .NET 10, RabbitMQ consumer, email + in-app notifications (port 8083) |
| `frontend` | React + TypeScript (strict) + Vite + Tailwind, OIDC with Keycloak (port 5173) |
| `infra/docker` | Files mounted by `docker-compose.yml` (Keycloak realm, Postgres init) |
| `scripts` | PowerShell helpers |
| `docs/adr` | Architecture Decision Records |

## Local infrastructure ports

| Service | URL / port | Notes |
|---|---|---|
| PostgreSQL | `localhost:5442` | one DB + owner per service (`case_db`/`case_user`, ...) + `keycloak`; host port via `POSTGRES_HOST_PORT` |
| Keycloak | http://localhost:8180 | realm `civicdesk`, admin console user from `.env` |
| RabbitMQ | `localhost:5672`, UI http://localhost:15672 | |
| MinIO | API http://localhost:9000, console http://localhost:9001 | community image `pgsty/minio`; buckets created by `minio-init` |
| Mailpit | SMTP `localhost:1025`, UI http://localhost:8025 | |

## Commands (PowerShell)

```powershell
# First time: create your local env file
Copy-Item .env.example .env

# Infrastructure
docker compose up -d
docker compose ps
docker compose down          # add -v to wipe data
```

More commands are added per service below as they are created.
