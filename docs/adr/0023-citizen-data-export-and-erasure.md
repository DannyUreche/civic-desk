# 0023. Citizen data export and account erasure

- Status: accepted
- Date: 2026-12-17

## Context

A city hall portal processes personal data, so its users have the GDPR rights of access (art. 15),
portability (art. 20) and erasure (art. 17). Each CivicDesk service holds part of a citizen's data:
case-service has the requests, document-service the files and job applications, notification-service the
notifications and e-mails, and Keycloak the login. Erasure is not absolute: a submitted request is a public
record that the city hall must keep under the archives law (art. 17(3)(b)), even after the account is gone.

## Decision

- **Export**: each service exposes `GET /api/me/export` with what it holds about the token's user. The account
  page calls the three in parallel and saves one JSON file in the browser. Nothing is assembled on a server,
  and no service reads another service's data. Files are not embedded: each one can still be downloaded from
  its request.
- **Erasure**: `POST /api/me/erasure` in case-service. In one transaction it:
  - deletes the user's drafts, with their history and their outbox events (which carry the applicant's name and
    e-mail address);
  - keeps the submitted requests;
  - writes `ACCOUNT_ERASED` to the audit log;
  - publishes `account.erased` through the outbox (ADR 0011).

  On that event:
  - document-service deletes the documents that are not locked, i.e. those of drafts, and all job applications;
  - notification-service deletes the user's notifications and read marks.

  Both handlers are idempotent.
- A draft never reached the city hall, so it is not a record. Migration V8 lets `case_event` rows of a DRAFT
  case be deleted. The history of a submitted case stays append-only, as before.
- **The login**: the app then forgets its session and redirects to Keycloak with
  `kc_action=delete_account`. Keycloak asks for the password and a last confirmation, then deletes the
  user. The realm enables that action, and the CITIZEN role includes `account/delete-account`.
  `seed-demo.ps1` adds both to a realm imported before this decision. App data is erased first: if the
  citizen cancels at Keycloak, their drafts are already gone but their submitted requests are untouched.
- Staff accounts (CLERK, HEAD_OF_DEPARTMENT, ADMIN) are closed by an administrator: the API answers 409
  `STAFF_ACCOUNT`.
- The public demo shares its accounts between visitors, so erasure is off there:
  - `ACCOUNT_ERASURE_ENABLED=false` makes case-service answer 409 `ERASURE_DISABLED`;
  - `seed-demo.ps1 -DisableAccountDeletion` switches off the Keycloak action;
  - the UI hides the button.

## Consequences

- Submitted requests keep the applicant's name and e-mail after the account is deleted. That is the legal
  record; removing them after the retention period would be a scheduled job, not part of this decision.
- A paid draft is deleted with its payment reference. Payments are simulated here; a real system keeps
  payments in its accounting system anyway.
- Rows are deleted before the stored files. A crash in between leaves orphan files in MinIO, never rows that
  point to missing files.
