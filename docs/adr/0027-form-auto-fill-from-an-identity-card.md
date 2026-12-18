# 0027. Form auto-fill from an identity card

- Status: accepted
- Date: 2026-12-18

## Context

Citizens type their personal numeric code (CNP) and address into forms, read off the identity card they then
upload anyway. Typos in a 13-digit number are the most common reason for a request for information, and
document-service already reads identity cards for the pre-check (ADR 0013).

## Decision

- **`POST /api/documents/read-id`** (citizens, 10 a minute per user) reads an image or PDF with the same
  `TextExtractor` (PDF text layer or Tesseract) and returns what `IdCardReader` found: last and first name, CNP
  (only with a valid checksum), birth date (from the CNP), address, expiry date and whether the card has expired.
- **Nothing is kept**: the file is read in memory and dropped, the text is not stored or logged, and no outside
  service sees it (no Claude here: labelled fields are read with rules). The citizen still uploads the card as a
  document when the request type requires one.
- **The form opts in by field names**: `cnp`, `address`, `firstName`, `lastName`, `fullName`. Request types stay
  data (ADR 0004); an administrator enables auto-fill by naming fields so, without a schema change.
- **The citizen stays in control**: only empty fields are filled, the filled fields are listed for checking, and the
  page warns when the card has expired or the name on it is not the account holder's.

## Consequences

- Fewer typos and faster forms; submit-time validation (CNP checksum, required fields) is unchanged.
- Labels are read in Romanian, English and French as printed on Romanian cards; other layouts (passports,
  residence permits) fill nothing and the citizen types as before.
- OCR costs CPU on document-service; the per-user limit and the 10 MB cap bound it.
