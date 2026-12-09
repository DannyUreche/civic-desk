# 0013. Advisory AI document pre-check with data minimization

- Status: accepted
- Date: 2026-12-09

## Context

Clerks open every attached document to check basic things: is it the document that was asked for,
is the identity card still valid, does the personal number (CNP) in the form match the card. Most of
this is mechanical. Documents contain personal data (identity cards), the decision on a request is a
legal act of the city hall, and an AI model can be wrong. The project also has to run without an AI
account (CI, demos).

## Decision

- **Advisory only.** The pre-check never changes a case, its status or the workflow. It produces a
  report next to the documents in the back office; the clerk decides. The UI says so.
- **Asynchronous.** document-service consumes `case.submitted` (ADR 0011) from its own queue
  `document-service.case-submitted` (manual ack, dead-letter queue) and analyzes each document once
  (unique `document_id`), so redelivery is harmless and submitting never waits for OCR.
- **Pipeline per document:**
  1. Text: PDF text layer (PdfPig) or OCR for PNG/JPEG (Tesseract, Romanian + English models
     downloaded by the build). Scanned PDFs are not rasterized; they are reported as "no text".
  2. Deterministic checks, no AI: numbers (CNP with checksum, cadastral and land-book numbers),
     expiry date on identity cards, presence of the applicant's name.
  3. Classification of the document type: Claude (`claude-opus-5-5`, structured JSON output, low
     effort) when `ANTHROPIC_API_KEY` is set, otherwise local keyword rules. Any AI failure or refusal
     falls back to the rules.
- **Data minimization.** Only redacted text is sent to the AI: every digit is masked and the applicant's
  name removed; images are never sent. The extracted text is not stored. Numbers are stored only as
  HMAC-SHA256 fingerprints (key `PRECHECK_HASH_KEY`), enough to compare them with the form.
- **Comparison at read time.** `GET /api/staff/documents/pre-check?caseId=` (department rules decided by
  case-service, as for documents) compares stored analyses with the current form, so a form corrected
  after a request for information is re-checked without new OCR.

## Alternatives considered

- **Send the image to a vision model.** Most accurate, but sends full identity documents (photo, CNP,
  address) to a third party. Rejected; OCR + redaction keeps personal data local.
- **Let the AI decide or block submission.** Faster for clear cases, but an automated decision on a
  public-service request needs legal grounds and human review (GDPR art. 22, EU AI Act). Rejected.
- **Run the pre-check inside the BPMN service task.** Would make submit slow and dependent on OCR and
  the AI provider. Rejected for the event-driven step.
- **Local LLM (e.g. Ollama).** No data leaves the server, but does not fit the 8 GB development machine.
  The classifier is an interface (`IDocumentClassifier`), so it can be added later.

## Consequences

- Clerks get a short list of points to check per document; warnings are hints, not verdicts.
- Redacted text can still contain personal data (an address, a parent's name). Production use with an
  external AI provider needs a data processing agreement; without one, run with the local rules
  (`PreCheck:Classifier=Heuristic`).
- Plain hashes of a CNP could be brute-forced; the HMAC key must be kept secret and rotated together
  with a re-analysis.
- Tesseract native binaries come with the NuGet package for Windows only; Linux images (phase 7)
  install the library from the distribution. The real-OCR test is Windows-only; the other tests use a
  fake OCR engine.
