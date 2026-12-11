# 0018. Dossiers: document lists checked by an agent

- Status: accepted
- Date: 2026-12-11

## Context

Many procedures are just "bring these documents": a hiring file (identity card, CV, diploma, medical
certificate, criminal record), a scholarship, a public-sector competition. Candidates are turned down
for a paper that has expired, is too old or is the wrong one, and the organization finds out only
after reading every file by hand. CivicDesk already reads documents (OCR, PDF text) and classifies them
for clerks (ADR 0013). The first use is an employer's hiring file, but nothing in it is specific to
hiring.

## Decision

- **A new module in document-service**, not a new service: it needs exactly what document-service
  already has (MinIO, text extraction, classifiers, EF Core). No workflow, no case: a dossier is a list of
  requirements, an application is one file per requirement.
- **Roles.** A new realm role `EMPLOYER` publishes dossiers (`/api/employer/...`); citizens apply
  (`/api/dossier-applications`); anyone reads published dossiers (`/api/public/dossiers`). A dossier is
  editable while a draft; once published its requirements are fixed, because applications point at them.
  An organization sees an application only after the candidate submits it; until then it is private.
  Someone else's dossier or application answers 404.
- **Requirements are data.** Each requirement has a label, the kind of document expected (ten kinds:
  identity card, CV, diploma, medical certificate, criminal record...), required or optional, and rules:
  issued within N months, must still be valid, at most N pages, in the candidate's name, plus free-text
  guidance.
- **The agent checks each file on upload**, synchronously, so the candidate sees the verdict at once:
  1. Text from the PDF text layer or OCR (as in ADR 0013).
  2. The kind of document: Claude with redacted text and a JSON schema when `ANTHROPIC_API_KEY` is set,
     otherwise keyword rules; any AI failure falls back to the rules.
  3. The rules, in code: expiry and issue dates, page count, the candidate's name. The model never
     decides a date or a number.
  The result is a list of findings with stable codes and the facts behind them (a date, a limit, the kind
  recognized), e.g. `TOO_OLD {date: 2026-07-12, limit: 3}`. The UI turns them into sentences in the
  user's language, including what to do next; the server never sends model-written text.
- **Advisory.** Findings are `ERROR`, `WARNING` or `INFO`. A missing required document blocks
  submission; an agent error does not (the candidate is warned and confirms). An unreadable file is a
  warning ("the organization will check it"), not an error, because scans without text are common.
- **Data minimization as in ADR 0013:** only redacted text goes to the AI, images never; the extracted
  text is not stored, only the findings.

## Alternatives considered

- **Reuse request types and cases (case-service)**: a hiring file is not a request to the city hall; it
  has no registration number, workflow, SLA or clerk. Forcing it into a case would blur both.
- **Let the model write the message to the candidate**: friendlier wording, but it could invent rules or
  dates, would need translation, and could not be tested. Codes + translated templates are exact and
  bilingual.
- **Check asynchronously after "submit" (like the case pre-check)**: the whole point is to fix the file
  before sending it, so the verdict must come while the candidate is still on the page.
- **Block submission on any agent error**: OCR and dates can be misread; a false error would lock out a
  valid candidate. The organization decides.

## Consequences

- Upload requests take a few seconds (OCR, and the AI call when configured); the UI says the agent is
  reading.
- The demo realm gains `EMPLOYER` and `employer.nordic`; `scripts/seed-demo.ps1` creates both in an
  existing Keycloak and seeds dossiers and applications (`-DossiersOnly` for just those).
- Notifications (e.g. "a candidate sent a file") are not wired yet: they would need dossier events on the
  broker (ADR 0011/0012).
- New kinds of document mean a new code in `DossierKinds`, the classifiers' rules and prompt, and two
  translations.
