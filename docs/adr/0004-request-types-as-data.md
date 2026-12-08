# 0004. Request types as data with a custom form schema

- Status: accepted
- Date: 2026-12-08

## Context

A city hall offers dozens of services (tax certificate, urban planning certificate, issue reports,
permits...). Each needs its own form fields, required documents, deadline (SLA), department and
workflow. Hard-coding each service means a developer and a deployment for every new service.

## Decision

A request type is a **row in the `request_type` table**, editable by an ADMIN through the API:

- `form_schema` (JSONB): the list of form fields, in a small CivicDesk-specific format:
  `name`, `type` (`TEXT`, `TEXTAREA`, `NUMBER`, `DATE`, `SELECT`, `CHECKBOX`, `EMAIL`, `PHONE`,
  `LOCATION`), bilingual `label`/`help`, and constraints (`required`, `minLength`, `maxLength`,
  `pattern`, `min`, `max`, `options`).
- `required_documents` (JSONB): document codes with bilingual labels, accepted MIME types, max size.
- `sla_days`, `department`, `fee`, `process_key` (the BPMN process started on submission).

The **same schema drives both sides**: the React app renders the form from it, and case-service
validates submitted data against it (the browser is never trusted). Validation errors are returned
as stable codes (`REQUIRED`, `PATTERN`, `OUT_OF_RANGE`...) that the UI translates.

## Alternatives considered

- **Standard JSON Schema + a generic form library** (e.g. react-jsonschema-form): powerful, but
  JSON Schema describes data, not UI (labels in two languages, map widgets, help texts), so we would
  need UI extensions anyway, plus large dependencies on both sides.
- **One Java class + React component per request type**: type-safe, but every new service needs code
  and a release, which is exactly what we want to avoid.

## Consequences

- An admin can add a service without a deployment, as long as an existing BPMN process fits it.
- The schema format is ours: it must be documented and validated when an admin saves it.
- Data of submitted cases is stored as JSONB (`form_data`), so querying individual fields needs
  JSONB operators; fields needed for filtering are copied to real columns when required.
