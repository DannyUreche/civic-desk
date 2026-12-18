using System.Formats.Asn1;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Security.Cryptography.Pkcs;
using System.Security.Cryptography.X509Certificates;
using System.Text;
using System.Text.RegularExpressions;
using DocumentService.Api.Certificates;
using DocumentService.Api.Configuration;
using DocumentService.Api.Messaging;
using DocumentService.Api.Tests.Infrastructure;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;

namespace DocumentService.Api.Tests;

/// <summary>Signed certificates (ADR 0030): the signature in the PDF covers every byte and names the published signer.</summary>
[Collection(DocumentServiceFixtureGroup.Name)]
public sealed partial class CertificateSigningTests(DocumentServiceFactory factory)
{
    [GeneratedRegex(@"/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]")]
    private static partial Regex ByteRange();

    /// <summary>Checks the PDF signature the way a reader does; returns the signer's certificate.</summary>
    internal static X509Certificate2 VerifySignature(byte[] pdf)
    {
        var text = Encoding.Latin1.GetString(pdf);
        var range = ByteRange().Match(text);
        Assert.True(range.Success, "The PDF has no signature");
        Assert.Contains("/adbe.pkcs7.detached", text, StringComparison.Ordinal);
        var (start1, length1, start2, length2) = (int.Parse(range.Groups[1].Value, System.Globalization.CultureInfo.InvariantCulture),
            int.Parse(range.Groups[2].Value, System.Globalization.CultureInfo.InvariantCulture),
            int.Parse(range.Groups[3].Value, System.Globalization.CultureInfo.InvariantCulture),
            int.Parse(range.Groups[4].Value, System.Globalization.CultureInfo.InvariantCulture));
        Assert.Equal(pdf.Length, start2 + length2); // the signature covers the whole file but its own value

        byte[] signedBytes = [.. pdf.AsSpan(start1, length1), .. pdf.AsSpan(start2, length2)];
        var hex = text[(length1 + 1)..(start2 - 1)]; // between '<' and '>'
        var contents = Convert.FromHexString(hex);
        AsnDecoder.ReadEncodedValue(contents, AsnEncodingRules.BER, out _, out _, out var used);
        var cms = new SignedCms(new ContentInfo(signedBytes), detached: true);
        cms.Decode(contents.AsSpan(0, used));
        cms.CheckSignature(verifySignatureOnly: true); // throws when a covered byte changed
        return cms.SignerInfos[0].Certificate!;
    }

    [Fact]
    public async Task IssuedCertificatesCarryAValidSignatureOfThePublishedSigner()
    {
        var caseId = factory.Cases.NewCase("citizen-sign-1", "APPROVED");
        Certificate certificate;
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            certificate = (await scope.ServiceProvider.GetRequiredService<CertificateIssuer>().IssueAsync(new CaseEventPayload(
                Guid.NewGuid(), "CASE_APPROVED", caseId, "CD-2026-000201", "TAX_CERTIFICATE",
                new LocalizedName("Certificat de atestare fiscală", "Tax clearance certificate"), "TAX",
                new PayloadApplicant("citizen-sign-1", "Ion Popescu"), DateTimeOffset.UtcNow), CancellationToken.None))!;
        }
        using var citizen = factory.ClientFor("citizen-sign-1", "CITIZEN");
        var pdf = await citizen.GetByteArrayAsync(new Uri($"/api/certificates/{certificate.Id}/content", UriKind.Relative));

        using var signer = VerifySignature(pdf);

        using var anonymous = factory.CreateClient();
        var pem = await anonymous.GetStringAsync(new Uri("/api/public/certificates/signing-certificate", UriKind.Relative));
        using var published = X509Certificate2.CreateFromPem(pem);
        Assert.Equal(published.RawData, signer.RawData);
        var verification = await anonymous.GetFromJsonAsync<CertificateVerification>(
            new Uri($"/api/public/certificates/{certificate.VerificationCode}", UriKind.Relative));
        Assert.Equal(Convert.ToHexStringLower(SHA256.HashData(signer.RawData)), verification!.SignerFingerprint);
        Assert.Contains("CivicDesk", verification.SignerSubject, StringComparison.Ordinal);

        // One changed byte in the text breaks it.
        var tampered = (byte[])pdf.Clone();
        var at = Encoding.Latin1.GetString(tampered).IndexOf("/Producer", StringComparison.Ordinal);
        tampered[at + 1] = (byte)'p';
        Assert.ThrowsAny<CryptographicException>(() => VerifySignature(tampered));
    }

    [Fact]
    public void AConfiguredKeyIsUsedInsteadOfATemporaryOne()
    {
        using var rsa = RSA.Create(2048);
        using var own = new CertificateRequest("CN=Primăria Test, C=RO", rsa, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1)
            .CreateSelfSigned(DateTimeOffset.UtcNow.AddMinutes(-5), DateTimeOffset.UtcNow.AddYears(1));
        var options = Options.Create(new CertificateSigningOptions
        {
            Key = Convert.ToBase64String(own.Export(X509ContentType.Pkcs12, "secret")),
            Password = "secret",
        });

        using var signer = new CertificateSigner(options, Options.Create(new CertificateOptions()), NullLogger<CertificateSigner>.Instance);
        var signed = signer.Sign(CertificatePdf.Render(new CertificateContent("Issuer", "CERT-1", "CD-1", "Certificat",
            "Certificate", "Ion Popescu", DateTimeOffset.UnixEpoch, "ABCDEFGHJKMN", "http://localhost/verify/ABCDEFGHJKMN")), "Test");

        Assert.False(signer.Signer.Temporary);
        using var used = VerifySignature(signed);
        Assert.Equal(own.Thumbprint, used.Thumbprint);
    }
}
