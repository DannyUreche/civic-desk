# 0006. Documents in S3-compatible storage, metadata in PostgreSQL, owned by document-service

- Status: accepted
- Date: 2026-12-09

## Context

Citizens upload identity cards, property deeds and photos (up to 25 MB). Later phases run OCR and
an AI pre-check on them and generate PDF certificates. Files contain personal data, must never be
served to the wrong person, and uploaded content cannot be trusted.

## Decision

- **document-service owns documents.** The browser uploads directly to it (multipart), not through
  case-service, so large files do not pass through two services.
- **Bytes in S3 (MinIO locally), metadata in PostgreSQL** (`document_db`): owner, case, type,
  size, SHA-256, object key, `locked` flag. Object keys are `cases/{caseId}/{documentId}`; the
  original file name is only metadata (sanitized), never part of a path.
- **Authorization:** every request carries the citizen's Keycloak token. On upload, document-service
  asks case-service for the case **with that same token**, so case-service's ownership rule decides
  ("not your case" = 404). Lists and downloads only return the caller's own documents.
- **Upload rules come from the request type** (accepted MIME types, max size), not from code.
- **The real type is detected from the file's first bytes** (PDF/JPEG/PNG signatures). The
  Content-Type header and extension are ignored, so a renamed `.exe` is rejected.
- **On submission** case-service calls `POST /api/documents/lock`; locked files cannot be deleted.

## Alternatives considered

- **Files as `bytea` in PostgreSQL** – simple and transactional, but bloats the database and its
  backups, and does not scale to many large files.
- **Pre-signed upload URLs straight to S3** – the best option at large scale, but the file would
  reach storage before its type is checked; can be added later.
- **Upload through case-service** – one fewer public service, but doubles the traffic and mixes
  concerns.

## Consequences

- Database row and object are written in two steps; a failure in between can leave an orphan
  object (harmless, cleanable by a periodic job).
- Uploads depend on case-service being up (synchronous ownership check). Acceptable: without it
  the citizen cannot submit anyway.
- The SHA-256 lets us prove later that a file was not modified after submission.
