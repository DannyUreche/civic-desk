# 0007. Proprietary license (all rights reserved)

- Status: accepted
- Date: 2026-12-09

## Context

The repository will be public on GitHub as a portfolio project. Code without a license is
already protected by copyright, but that is not obvious to readers, and an explicit notice
makes the author's intent clear.

## Decision

Publish the code as "source available, all rights reserved": a `LICENSE` file states that the
contents may be viewed but not copied, modified, distributed or reused without written
permission. The notice is repeated in the README, in the .NET assembly metadata
(`Directory.Build.props`), in the Maven `pom.xml` and as `"license": "UNLICENSED"` in the
frontend `package.json`.

## Consequences

- Recruiters and interviewers can read the code; nobody may legally reuse it.
- Contributions from others are not expected; any change of license is the owner's decision.
- Third-party dependencies keep their own licenses.
