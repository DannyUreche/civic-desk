using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using DocumentService.Api.Configuration;
using Microsoft.Extensions.Options;
using PdfSharp.Pdf;
using PdfSharp.Pdf.IO;
using PdfSharp.Pdf.Signatures;

namespace DocumentService.Api.Certificates;

/// <summary>Who signed a certificate, as shown on the verification page.</summary>
public sealed record SignerInfo(string Subject, string Fingerprint, DateTimeOffset NotAfter, bool Temporary);

/// <summary>
/// Signs issued certificates (ADR 0030): a PDF signature (CMS, SHA-256, <c>adbe.pkcs7.detached</c>) that PDF readers
/// check by themselves, so a changed byte shows as a broken signature even without the verification page. The key is
/// a PKCS#12 file from configuration; without one a temporary self-signed key is made at start-up, which is enough for
/// a demo but changes on every restart.
/// </summary>
public sealed class CertificateSigner : IDisposable
{
    private readonly X509Certificate2 certificate;

    public CertificateSigner(IOptions<CertificateSigningOptions> options, IOptions<CertificateOptions> certificates,
        ILogger<CertificateSigner> logger)
    {
        var settings = options.Value;
        if (string.IsNullOrWhiteSpace(settings.Key))
        {
            certificate = CreateTemporary(certificates.Value.IssuerName);
            Signer = Describe(certificate, temporary: true);
            logger.TemporarySigningKey(Signer.Fingerprint);
        }
        else
        {
            certificate = X509CertificateLoader.LoadPkcs12(Convert.FromBase64String(settings.Key), settings.Password,
                X509KeyStorageFlags.EphemeralKeySet);
            if (!certificate.HasPrivateKey)
            {
                throw new InvalidOperationException("The certificate signing key has no private key");
            }
            Signer = Describe(certificate, temporary: false);
        }
    }

    public SignerInfo Signer { get; }

    /// <summary>The public certificate in PEM, for anyone who wants to check signatures with their own tools.</summary>
    public string CertificatePem => certificate.ExportCertificatePem();

    public byte[] Sign(byte[] pdf, string reason)
    {
        using var document = PdfReader.Open(new MemoryStream(pdf), PdfDocumentOpenMode.Modify);
        var options = new DigitalSignatureOptions
        {
            Reason = reason,
            Location = "CivicDesk",
            ContactInfo = "CivicDesk demo",
            AppName = "CivicDesk",
        };
        DigitalSignatureHandler.ForDocument(document, new PdfSharpDefaultSigner(certificate, PdfMessageDigestType.SHA256, null), options);
        using var signed = new MemoryStream();
        document.Save(signed);
        return signed.ToArray();
    }

    public void Dispose() => certificate.Dispose();

    internal static X509Certificate2 CreateTemporary(string issuerName)
    {
        using var rsa = RSA.Create(3072);
        var subject = new X500DistinguishedNameBuilder();
        subject.AddCountryOrRegion("RO");
        subject.AddOrganizationName(issuerName);
        subject.AddCommonName("CivicDesk certificate signing (temporary demo key)");
        var request = new CertificateRequest(subject.Build(), rsa, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
        request.CertificateExtensions.Add(new X509KeyUsageExtension(
            X509KeyUsageFlags.DigitalSignature | X509KeyUsageFlags.NonRepudiation, critical: true));
        request.CertificateExtensions.Add(new X509BasicConstraintsExtension(false, false, 0, critical: true));
        var now = DateTimeOffset.UtcNow;
        using var created = request.CreateSelfSigned(now.AddMinutes(-5), now.AddYears(5));
        // Round trip through PKCS#12 so the private key is usable for signing on every platform.
        return X509CertificateLoader.LoadPkcs12(created.Export(X509ContentType.Pkcs12), null, X509KeyStorageFlags.EphemeralKeySet);
    }

    private static SignerInfo Describe(X509Certificate2 certificate, bool temporary) => new(
        certificate.GetNameInfo(X509NameType.SimpleName, forIssuer: false),
        Convert.ToHexStringLower(SHA256.HashData(certificate.RawData)),
        certificate.NotAfter.ToUniversalTime(),
        temporary);
}
