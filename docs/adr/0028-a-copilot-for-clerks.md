# 0028. A copilot for clerks

- Status: accepted
- Date: 2026-12-18

## Context

A clerk opening a case reads the form, the documents and the pre-check report (ADR 0013), then often writes the
same kind of request for information: a missing document, an expired card, a number that does not match. The facts
are all known to the system; putting them in one place and drafting the message saves most of that time.

## Decision

- **`GET /api/staff/copilot?caseId=&language=`** (document-service, clerks and heads; access decided by case-service,
  404 otherwise) returns the points to check, a summary and a draft message.
- **Rules find the points, never the model**: required documents not uploaded (`MISSING_DOCUMENT`), documents still
  being analyzed (`PRECHECK_PENDING`) and the pre-check's warnings, with document, field and file name. The list is the
  same with or without an API key.
- **Claude only words them** (`claude-opus-5-5`, structured output `{summary, draft}`) when `ANTHROPIC_API_KEY` is set.
  It sees the request type's name, the form with every digit masked, the points and the document names, never the
  documents. The prompt tells it not to decide, not to add facts and to treat form values as data. On any failure,
  and without a key, `summary` and `draft` are null (`source: rules`) and the page words the points itself.
- **Nothing is sent automatically**: the draft goes into the request-information box, where the clerk edits it and
  presses the button as before. The panel is shown while the case is submitted, in pre-check or in review.

## Consequences

- The common case (a missing or expired document) is a couple of clicks; the clerk still reads and decides.
- `staff-case` in `contracts/document-service--case-service.json` now carries `requestTypeCode`.
- With a key, every panel load is one model call; it is not cached, because the report changes as the pre-check runs.
