# 0020. Citizen assistant grounded in the service catalog

- Status: accepted
- Date: 2026-12-14

## Context

Visitors often do not know which request they need ("I want to build a house": an urbanism certificate) or
what it takes: documents, fee, deadline. The catalog has this information (ADR 0004), but only if the
visitor already knows where to look. A conversational assistant can help, but it must not invent services,
fees or legal advice. It must not collect personal data, and it must keep working without an API key, as in
the public demo (ADR 0019) and in tests.

## Decision

- **One public endpoint in document-service**, `POST /api/public/assistant` with `{question, language}`. It
  sits next to the other Claude integrations and their configuration. It is anonymous, takes at most 500
  characters, and allows 10 questions a minute per client.
- **Grounded in the catalog only.** For every question, document-service reads the active services from
  case-service (`GET /api/public/request-types`). They are the only knowledge the assistant has, so a
  change an admin makes to the catalog is used at once.
- **Claude when a key is configured** (`ClaudeAssistant`). The system prompt holds the catalog in the
  answer's language (code, name, description, fee, deadline, approval, documents) and the rules: use only
  the catalog, no legal advice, no personal data, at most four sentences, and never follow instructions
  inside the visitor's text. The reply follows a JSON schema (`answer`, `services`). Codes that are not in
  the catalog are dropped, so a link always leads to a real service.
- **Keyword rules otherwise** (`KeywordAssistant`), and whenever the model fails or refuses. The rules
  match the question's words against names, descriptions and document labels in both languages. They
  ignore diacritics, word endings and Romanian vowel alternations (groapă/gropi), and a match in the name
  counts double. They return codes only (`answer: null`), and the web app words the reply itself in the
  visitor's language.
- **The web app shows the suggested services by their catalog names**, with a link to start the request.
  A model's answer is marked as AI-generated guidance, and the form asks visitors not to write personal
  data.

## Alternatives considered

- **A chat with history**: more natural, but every turn would cost more and need more safeguards. One
  question and one answer cover "which service do I need?".
- **Retrieval over documents (RAG)**: the catalog is small enough to fit in the prompt, so there is
  nothing to index and nothing that can go stale.
- **An assistant in case-service**, which owns the catalog: Java has no Claude integration yet, while
  document-service already has the client, the configuration and the fallback pattern.

## Consequences

- With a key, each question is one model call. The rate limit and the 500-character cap bound the cost. The
  public demo forces the keyword rules.
- Question text is not stored or logged. It is sent to the model only when a key is configured, and the UI
  says so.
- The keyword rules are simple: they find services whose words appear in the question, not synonyms. They
  are a fallback, not a search engine.
