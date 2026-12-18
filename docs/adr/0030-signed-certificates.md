# 0030. Signed certificates

- Status: accepted
- Date: 2026-12-18

## Context

A certificate is checked today by its QR code and by comparing the PDF's SHA-256 on the verification page
(ADR 0014). Both need CivicDesk to be online and the reader to know about the page. A digital signature inside the
PDF is checked by any PDF reader, offline, and shows at once whether the file was changed after issue.

## Decision

- **Every new certificate PDF is signed** by document-service right after rendering: a PDF signature with a CMS
  (PKCS #7) SHA-256 signature, SubFilter `adbe.pkcs7.detached`, covering the whole file but the signature value. The
  stored SHA-256 is that of the signed file, so the hash check is unchanged.
- **PDFsharp 6.2.4 (MIT)** writes the signature. PDFsharp 6.5 is AGPL-3.0, which this proprietary code cannot use
  (ADR 0007): the version is pinned and Dependabot ignores 6.3 and later. `System.Security.Cryptography.Pkcs` is
  referenced directly at 10.0.x because PDFsharp brings in a vulnerable 8.0.x.
- **The key comes from the environment**: `CERTIFICATE_SIGNING_KEY` (base64 PKCS#12) and
  `CERTIFICATE_SIGNING_PASSWORD`. Without them a temporary self-signed RSA-3072 key is made at start-up and a warning
  is logged; that is enough for development and the nightly-reset demo, where certificates do not outlive the key.
- **Anyone can see who signed**: each certificate row keeps the signer's name and the SHA-256 of its certificate; the
  public verification response returns them and `GET /api/public/certificates/signing-certificate` serves the current
  signing certificate in PEM. The verification page shows both.

## Consequences

- A reader shows a valid but untrusted signature, because the key is self-signed: trusting it means importing the
  published certificate. A real deployment would use a qualified certificate from a trust service provider (eIDAS).
- This is not a PAdES baseline signature: that needs the `ETSI.CAdES.detached` SubFilter and the signing-certificate
  attribute, which PDFsharp does not write, and long-term validation needs a timestamp authority. The signature format
  is isolated in `CertificateSigner`, so a PAdES library can replace it without touching the issuing flow.
- The Helm chart and Terraform do not pass a key yet; pods use a temporary one.
