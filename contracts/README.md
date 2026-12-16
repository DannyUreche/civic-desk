# Contracts between services

Each file holds what one service (the consumer) expects from another (the provider), as example
requests and responses (ADR 0022). Both sides test against the same file, so a change that breaks a
call fails in the pull request that makes it:

| File | Consumer test | Provider verification |
|---|---|---|
| `document-service--case-service.json` | `ContractConsumerTests` (document-service) | `ContractVerificationTests` (case-service) |
| `case-service--document-service.json` | `DocumentClientContractTests` (case-service) | `ContractVerificationTests` (document-service) |

## Format

- `state` names the data the provider sets up before the request; `{caseId}` in a path or body is
  replaced by the id that set-up created.
- `user` is a demo account whose roles and department the provider's test gives the request; no `user`
  means an anonymous call.
- `response.status` must match exactly. `response.body` is an example: the provider's body must have
  every field it shows, with the same JSON type (string, number, boolean, object, array). For an array,
  every element must match the first example element. Extra fields are allowed: the consumer ignores them.
- The consumer test serves the example response to the real HTTP client and checks that the client sends
  the request the contract describes and reads the response.

Add an interaction when a consumer starts calling a new endpoint, and give it a test on both sides.
