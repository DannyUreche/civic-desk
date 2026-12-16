# 0022. Contract tests as shared JSON files

- Status: accepted
- Date: 2026-12-16

## Context

The services call each other over HTTP. document-service asks case-service who owns a case, what a request
type accepts, what the catalog holds and what a clerk may see. case-service asks document-service for a case's
documents and locks them on submit. Each side tests its own half with a fake of the other (`FakeCaseServiceClient`,
a mocked `DocumentClient`), so a renamed field or a changed status code passed every test and broke only at run
time, in the end-to-end tests at best.

Pact is the usual tool. Here it would add a native library to both builds, a broker (or files copied between
projects) and a release cycle that lags behind Spring Boot 4 and .NET 10. All services live in one repository,
so the contract can simply be a file both sides read.

## Decision

- **One JSON file per consumer and provider** in `contracts/`: `document-service--case-service.json` and
  `case-service--document-service.json`. Each interaction has an id, a provider state, a request (method, path,
  demo user, body) and the expected response (status and an example body). The format is in `contracts/README.md`.
- **Matching is by shape**: the status must be equal; the provider's body must have every field of the example,
  with the same JSON type, and every array element must match the first example. Extra fields are allowed,
  because the consumers ignore them. Values are not compared: they depend on the data.
- **Consumer tests** run the real HTTP client (`HttpCaseServiceClient`, `HttpDocumentClient`) against a stub
  that answers with the example response. They check the method, path, token and body the client sends and
  that it reads the example. A test also lists the interaction ids, so a new interaction cannot be added
  without a consumer test.
- **Provider tests** start the real application (MockMvc with Testcontainers in case-service,
  `WebApplicationFactory` in document-service), create the data each state names through the API, replay the
  request as the named demo user and compare the response with the example.
- CI runs both services' jobs when a file in `contracts/` changes.

## Consequences

- A change that breaks a call between services fails in the pull request that makes it, on the side that made it.
- No new dependency; each side has about 80 lines of matching code, in its own language.
- The contracts cover only what the consumers use, not the whole API: OpenAPI documentation stays a separate need.
- notification-service is not covered: it reads RabbitMQ events, not HTTP. Event payloads could get the same
  treatment later (`case.*` messages as examples).
- Provider states are plain strings matched in each provider test; an unknown state fails the test.
