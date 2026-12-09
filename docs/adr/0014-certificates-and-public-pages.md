# 0014. Verifiable PDF certificates and public pages without an account

- Status: accepted
- Date: 2026-12-09

## Context

An approved request ends with a document the citizen shows to a bank, a notary or another office.
Whoever receives it must be able to check that it is genuine without calling the city hall. Citizens
(or a relative at the counter) also want to see how a request is going without creating an account.
Both pages are public, so they must not leak personal data or help anyone guess their way in. The
project is a portfolio: its documents must never pass for those of a real authority.

## Decision

- **Certificate on approval.** document-service consumes `case.approved` (ADR 0011) and issues one
  certificate per case (unique `case_id`; redelivery does nothing). The PDF is rendered with QuestPDF
  (Community License), stored in MinIO, and its SHA-256 is recorded. Fixed PDF metadata dates make the
  bytes depend only on the content.
- **Verification by code.** Each certificate carries a random 12-character code (31-letter alphabet,
  about 2^59 values) printed under a QR code that opens `/verify/{code}`. The public endpoint
  `GET /api/public/certificates/{code}` (rate limited per client) returns the number, type, issue date,
  the holder's initials and the SHA-256. The verification page can hash a PDF **in the browser** and
  compare: the file never leaves the visitor's computer.
- **Fictional issuer, visible disclaimer.** Certificates name "Primăria Municipiului Exemplu
  (demonstrație CivicDesk)" and carry "DOCUMENT DEMONSTRATIV – FĂRĂ VALOARE JURIDICĂ".
- **Public status tracking.** `POST /api/public/cases/track` with registration number + access code
  (ADR 0005: the code is stored as a BCrypt hash). POST keeps the code out of URLs and logs. The answer
  shows the request type, status, dates and the citizen-visible steps; never form data, names or
  messages. An unknown number and a wrong code give the same 404, and a dummy BCrypt comparison keeps
  their timing equal. Attempts are limited per client address (20 / 15 min) and per registration number
  (5 failures / 15 min), so spreading guesses over many addresses does not help.

## Alternatives considered

- **Digital signature (PAdES) with a qualified certificate.** The legally right answer for a real city
  hall, but needs a qualified signing certificate and an HSM; out of scope for a demo. The SHA-256 check
  gives tamper evidence; signing can be added in the issuer without changing the verification flow.
- **Putting the data in the QR code itself.** Works offline but anyone can generate such a QR code; only
  a lookup against the issuer proves authenticity.
- **Showing the full holder name on the verification page.** Helpful, but turns the endpoint into a name
  lookup for anyone holding a code. Initials confirm the paper the visitor already holds.
- **Rate limiting in a shared store (Redis).** Needed with several instances; in-memory windows are
  enough for one instance and keep the local setup small.

## Consequences

- A forged or edited PDF is detected either by an unknown code or by a different fingerprint.
- Revocation (a certificate cancelled after issue) is not modelled yet; the verification response is the
  place to add it.
- The in-memory limiters reset on restart and are per instance; phase 7 deployment notes must mention it.
- Certificates generated before a template change keep their old look and hash, which is correct.
