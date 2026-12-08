# 0001. Record architecture decisions

- Status: accepted
- Date: 2026-12-08

## Context

CivicDesk combines several services, languages and infrastructure components. Many choices
(workflow engine, messaging, identity provider, data protection) are not obvious from the code,
and the reasons behind them get lost quickly.

## Decision

We record every significant architectural decision as a short Markdown file in `docs/adr/`,
following the format in `0000-template.md` (Context, Decision, Alternatives, Consequences).
ADRs are numbered sequentially and never rewritten: a changed decision gets a new ADR that
supersedes the old one.

## Alternatives considered

- **Wiki pages** – live outside the repository and drift away from the code.
- **No documentation** – the "why" is lost; new contributors repeat old discussions.

## Consequences

- Decisions are reviewable in pull requests next to the code they affect.
- Small writing overhead for each significant decision.
