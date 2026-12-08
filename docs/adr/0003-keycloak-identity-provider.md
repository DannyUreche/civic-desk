# 0003. Keycloak as identity provider (OIDC)

- Status: accepted
- Date: 2026-12-08

## Context

CivicDesk has four roles (CITIZEN, CLERK, HEAD_OF_DEPARTMENT, ADMIN) and public pages that need
no login. Services written in Java and .NET must all trust the same user identity. Writing our
own login, password storage and token issuing would be insecure and a lot of work.

## Decision

Use **Keycloak** as the OpenID Connect provider:

- One realm `civicdesk`, imported at startup from `infra/docker/keycloak/civicdesk-realm.json`,
  with realm roles for the four roles and demo users for each of them.
- The frontend is a **public client** using the **Authorization Code flow with PKCE** (no client
  secret in the browser).
- Backend services are **OAuth2 resource servers**: they validate the JWT signature with the
  realm's public keys (JWKS) and read roles from the `realm_access.roles` claim.
- An audience mapper adds `case-service` to the access token's `aud` claim, and services check it.

## Alternatives considered

- **Custom auth with Spring Security + database** – reinventing password storage, MFA, account
  recovery; high security risk.
- **Hosted IdP (Auth0, Entra ID)** – good in production, but needs an external account and
  internet access, and is harder to run fully offline for a demo. Keycloak speaks the same
  standard (OIDC), so switching later only changes configuration.

## Consequences

- Login, logout, password policies and MFA come for free; the realm file makes setup reproducible.
- Services never see passwords, only signed tokens.
- Keycloak is one more container to run (around 500 MB RAM locally).
- The demo realm contains demo passwords; they are documented as local-only and must never be
  used in a real deployment.
