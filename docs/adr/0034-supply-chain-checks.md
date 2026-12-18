# 0034. Supply-chain checks: SBOM and image vulnerability scan

- Status: accepted
- Date: 2026-12-18

## Context

The images bundle far more than our code: a JRE or .NET runtime, an OS, Tesseract, nginx and hundreds of libraries.
Dependabot (ADR 0016 follow-up) proposes updates for what the build files name, but not for OS packages of a base
image, and nothing listed what an image actually contains.

## Decision

- **Every image built in CI gets an SBOM**: Trivy writes a CycloneDX file per image (`sbom-<image>.cdx.json`), uploaded
  as a build artifact, so "are we affected by CVE-X?" is answered by searching a file.
- **And a vulnerability scan that fails the build** on HIGH or CRITICAL findings that have a fix (`ignore-unfixed`):
  those are the ones we can act on. Accepted exceptions go in `.trivyignore`, one CVE per line with a reason and a date
  to revisit, like `.zap/rules.tsv` for the web scan.
- **CI also runs weekly** (Monday 05:00 UTC), so vulnerabilities published since the last change are found without a
  commit.
- **First findings fixed at the source**: the runtime stages upgrade their OS packages (`apk upgrade` for nginx/Alpine,
  `apt-get upgrade` for case-service), and case-service overrides `rabbit-amqp-client.version` to 5.39.0 because Spring
  Boot 4.0.10 manages a vulnerable 5.27.1.

## Consequences

- A newly published CVE can fail a build that changed nothing related; the fix is usually a rebuild with upgraded
  packages, a dependency bump, or a documented `.trivyignore` entry.
- Images are not signed or pushed (ADR 0016); signing (cosign) and SBOM attestation belong with a registry.
