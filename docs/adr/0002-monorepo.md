# 0002. Single monorepo for all services

- Status: accepted
- Date: 2026-12-08

## Context

The system has three backend services (Java and .NET), a React frontend, local infrastructure
(docker compose), and later Helm charts and Terraform. One developer works on all of them, and
features often touch several components at once (e.g. a new event changes the producer, the
consumer and the UI).

## Decision

Keep everything in one Git repository:

- `services/<name>` for each backend service, each with its own build (Maven / dotnet).
- `frontend/` for the web app.
- `infra/` for docker, Helm and Terraform files.
- One CI workflow with path filters so each component is built and tested only when it changes.

Services stay independent at runtime: separate databases, communication only through HTTP APIs
and RabbitMQ events, no shared code libraries between languages.

## Alternatives considered

- **One repository per service (polyrepo)** – mirrors team ownership in large organisations, but
  adds overhead for a single developer: cross-cutting changes need several coordinated PRs and
  versioned contracts from day one.

## Consequences

- Atomic commits across services; one place to clone and run the whole system.
- Discipline is needed so services do not reach into each other's folders or databases.
- CI must use path filters to stay fast.
