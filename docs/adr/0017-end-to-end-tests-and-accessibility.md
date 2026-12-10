# 0017. End-to-end tests and accessibility checks

- Status: accepted
- Date: 2026-12-10

## Context

Each service has its own tests (Testcontainers, WebApplicationFactory, Vitest), but none of them proves
that the pieces work together. A public-sector portal must also be usable by everyone. Romanian public
websites fall under the EU Web Accessibility Directive, which points to EN 301 549 and WCAG.
Accessibility was designed in from phase 1 (labels, error summaries, focus management, contrast), but
nothing checked it automatically. Running the tests also showed that something only fails on Linux:
the document-service tests had been red in CI since phase 4 because of a path-handling bug.

## Decision

- **Playwright end-to-end tests** in `frontend/e2e`, against the real application: the four images
  and the infrastructure started by the docker compose profile `app`. Login goes through the real
  Keycloak page. One serial journey covers the main story: a citizen files a request (form, upload,
  payment, submit), a clerk sees the pre-check and approves, the citizen downloads the certificate and
  verifies its hash on the public page, and anyone tracks the request with the access code. Public pages
  have their own tests (wrong access code, unknown certificate, page titles, skip link).
- **Role- and label-based locators, texts from the app's translation file.** Tests find elements the
  way assistive technology does (`getByRole`, `getByLabel`), so a missing label or name fails a test.
  Texts are read from `src/i18n/ro.json` instead of being copied into the tests.
- **axe-core on every page the journey visits**, with the WCAG 2.0/2.1/2.2 A and AA rules. Any
  violation fails the test. axe finds only part of the problems, so keyboard behaviour (skip link,
  focus after navigation) has explicit tests.
- **Accessibility fixes found this way:** the language button showed "EN" but was named "Switch to
  English" (WCAG 2.5.3 Label in Name), so it now shows the other language's name with `lang`. Every
  page now has its own title, taken from its `h1` (2.4.2). After a navigation the focus moves to the main
  content (2.4.3).
- **In CI**, an `e2e` job starts the compose `app` profile and runs the suite in Chromium. It uploads the
  Playwright report and prints the service logs when a test fails. End-to-end tests are not part of
  `npm test`: unit tests stay fast and need no infrastructure.

## Alternatives considered

- **Cypress**: similar, but Playwright handles the cross-origin Keycloak login and file downloads
  natively, and its role-based locators match the accessibility goal.
- **E2E against the k3d cluster**: closest to production, but slower to start in CI, and the cluster's
  host names need hosts-file entries on Windows. The compose profile uses the same images.
- **Mocked backends in the browser tests**: fast, but they would not catch integration problems such as
  issuer and URL mismatches, event delivery or certificate issuing, which are the point of these tests.
- **A one-time manual audit only**: still needed (screen-reader passes, zoom, reading order), but
  without an automated check accessibility regresses silently.

## Consequences

- The main story is verified end to end on every relevant change, including asynchronous steps (OCR
  pre-check, certificate issuing) and the browser-side PDF hash.
- The suite takes a few minutes and needs about 3 GB of memory for the whole stack; locally it runs on
  demand (`npm run e2e`).
- Automated checks do not replace testing with real assistive technology; that remains a manual step
  before a real deployment.
