using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using DocumentService.Api.Certificates;
using DocumentService.Api.Documents;
using DocumentService.Api.Messaging;
using DocumentService.Api.Tests.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using UglyToad.PdfPig;

namespace DocumentService.Api.Tests;

[Collection(DocumentServiceFixtureGroup.Name)]
public sealed class CertificateTests(DocumentServiceFactory factory)
{
    private static CaseEventPayload Approved(Guid caseId, string applicantId, string number) => new(
        Guid.NewGuid(), "CASE_APPROVED", caseId, number, "TAX_CERTIFICATE",
        new LocalizedName("Certificat de atestare fiscală", "Tax clearance certificate"), "TAX",
        new PayloadApplicant(applicantId, "Ștefan Țurcanu"), new DateTimeOffset(2026, 12, 9, 10, 30, 0, TimeSpan.Zero));

    private async Task<Certificate?> IssueAsync(CaseEventPayload payload)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        return await scope.ServiceProvider.GetRequiredService<CertificateIssuer>().IssueAsync(payload, CancellationToken.None);
    }

    [Fact]
    public async Task ApprovedCaseGetsOneCertificateThatTheCitizenCanDownload()
    {
        var caseId = factory.Cases.NewCase("citizen-cert-1", "APPROVED");
        var certificate = await IssueAsync(Approved(caseId, "citizen-cert-1", "CD-2026-000101"));
        Assert.NotNull(certificate);
        // Redelivery of the event: nothing new.
        Assert.Null(await IssueAsync(Approved(caseId, "citizen-cert-1", "CD-2026-000101")));

        using var citizen = factory.ClientFor("citizen-cert-1", "CITIZEN");
        var info = await citizen.GetFromJsonAsync<CertificateResponse>(new Uri($"/api/certificates?caseId={caseId}", UriKind.Relative));
        Assert.Equal("CERT-2026-000101", info!.CertificateNumber);

        var pdf = await citizen.GetByteArrayAsync(new Uri($"/api/certificates/{info.Id}/content", UriKind.Relative));
        Assert.Equal(info.Sha256, Convert.ToHexStringLower(SHA256.HashData(pdf)));

        using var document = PdfDocument.Open(pdf);
        var text = string.Join(' ', document.GetPages().SelectMany(p => p.GetWords()).Select(w => w.Text));
        Assert.Contains("CERT-2026-000101", text, StringComparison.Ordinal);
        Assert.Contains("Ștefan", text, StringComparison.Ordinal);
        Assert.Contains(info.VerificationCode, text, StringComparison.Ordinal);
        Assert.Contains("DEMONSTRATIV", text, StringComparison.Ordinal);
    }

    /// <summary>Lets another delivery of the same event issue the certificate while this one uploads its PDF.</summary>
    private sealed class RacingStorage(IDocumentStorage inner, Func<Task> competitor) : IDocumentStorage
    {
        private bool _raced;

        public async Task PutAsync(string key, Stream content, string contentType, CancellationToken ct)
        {
            if (!_raced)
            {
                _raced = true;
                await competitor();
            }

            await inner.PutAsync(key, content, contentType, ct);
        }

        public Task<Stream> GetAsync(string key, CancellationToken ct) => inner.GetAsync(key, ct);

        public Task DeleteAsync(string key, CancellationToken ct) => inner.DeleteAsync(key, ct);
    }

    [Fact]
    public async Task AParallelDeliveryNeitherOverwritesNorDeletesTheIssuedPdf()
    {
        var caseId = factory.Cases.NewCase("citizen-cert-race", "APPROVED");
        var approved = Approved(caseId, "citizen-cert-race", "CD-2026-000199");
        Certificate? winner = null;

        await using var scope = factory.Services.CreateAsyncScope();
        var storage = new RacingStorage(
            scope.ServiceProvider.GetRequiredService<IDocumentStorage>(),
            async () => winner = await IssueAsync(approved));
        var loser = ActivatorUtilities.CreateInstance<CertificateIssuer>(scope.ServiceProvider, storage);

        Assert.Null(await loser.IssueAsync(approved, CancellationToken.None));
        Assert.NotNull(winner);
        using var citizen = factory.ClientFor("citizen-cert-race", "CITIZEN");
        var pdf = await citizen.GetByteArrayAsync(new Uri($"/api/certificates/{winner.Id}/content", UriKind.Relative));
        Assert.Equal(winner.Sha256, Convert.ToHexStringLower(SHA256.HashData(pdf)));
    }

    private sealed class RecordingStorage(IDocumentStorage inner) : IDocumentStorage
    {
        public List<string> Stored { get; } = [];

        public List<string> Deleted { get; } = [];

        public async Task PutAsync(string key, Stream content, string contentType, CancellationToken ct)
        {
            Stored.Add(key);
            await inner.PutAsync(key, content, contentType, ct);
        }

        public Task<Stream> GetAsync(string key, CancellationToken ct) => inner.GetAsync(key, ct);

        public async Task DeleteAsync(string key, CancellationToken ct)
        {
            Deleted.Add(key);
            await inner.DeleteAsync(key, ct);
        }
    }

    [Fact]
    public async Task AFailedSaveLeavesNoPdfBehind()
    {
        var caseId = factory.Cases.NewCase("citizen-cert-fail", "APPROVED");
        // Longer than its column: the insert fails after the PDF is stored, as a database failure would.
        var approved = Approved(caseId, "citizen-cert-fail", "CD-2026-000200-" + new string('9', 30));
        await using var scope = factory.Services.CreateAsyncScope();
        var storage = new RecordingStorage(scope.ServiceProvider.GetRequiredService<IDocumentStorage>());
        var issuer = ActivatorUtilities.CreateInstance<CertificateIssuer>(scope.ServiceProvider, storage);

        await Assert.ThrowsAsync<DbUpdateException>(() => issuer.IssueAsync(approved, CancellationToken.None));

        var stored = Assert.Single(storage.Stored);
        Assert.Equal(stored, Assert.Single(storage.Deleted));
    }

    [Fact]
    public async Task OtherCitizensCannotSeeTheCertificate()
    {
        var caseId = factory.Cases.NewCase("citizen-cert-2", "APPROVED");
        var certificate = (await IssueAsync(Approved(caseId, "citizen-cert-2", "CD-2026-000102")))!;
        using var stranger = factory.ClientFor("citizen-cert-other", "CITIZEN");

        using var info = await stranger.GetAsync(new Uri($"/api/certificates?caseId={caseId}", UriKind.Relative));
        using var content = await stranger.GetAsync(new Uri($"/api/certificates/{certificate.Id}/content", UriKind.Relative));

        Assert.Equal(HttpStatusCode.NotFound, info.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, content.StatusCode);
    }

    [Fact]
    public async Task AMalformedCaseIdIsABadRequest()
    {
        using var citizen = factory.ClientFor("citizen-cert-bad", "CITIZEN");

        using var empty = await citizen.GetAsync(new Uri("/api/certificates?caseId=", UriKind.Relative));
        using var garbage = await citizen.GetAsync(new Uri("/api/certificates?caseId=not-a-guid", UriKind.Relative));

        Assert.Equal(HttpStatusCode.BadRequest, empty.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, garbage.StatusCode);
    }

    [Fact]
    public async Task AnyoneWithTheCodeCanVerifyWithoutLoggingIn()
    {
        var caseId = factory.Cases.NewCase("citizen-cert-3", "APPROVED");
        var certificate = (await IssueAsync(Approved(caseId, "citizen-cert-3", "CD-2026-000103")))!;
        using var anonymous = factory.CreateClient();

        var verification = await anonymous.GetFromJsonAsync<CertificateVerification>(
            new Uri($"/api/public/certificates/{certificate.VerificationCode.ToLowerInvariant()}", UriKind.Relative));
        using var unknown = await anonymous.GetAsync(new Uri("/api/public/certificates/AAAAAAAAAAAA", UriKind.Relative));

        Assert.Equal("CERT-2026-000103", verification!.CertificateNumber);
        Assert.Equal("Ș. Ț.", verification.HolderInitials);
        Assert.Equal(certificate.Sha256, verification.Sha256);
        Assert.Equal(HttpStatusCode.NotFound, unknown.StatusCode);
    }

    [Fact]
    public void QrCodePointsToTheVerificationPage()
    {
        var pdf = CertificatePdf.Render(new CertificateContent("Issuer", "CERT-1", "CD-1", "Certificat", "Certificate",
            "Ion Popescu", DateTimeOffset.UnixEpoch, "ABCDEFGHJKMN", "http://localhost:5180/verify/ABCDEFGHJKMN"));

        using var document = PdfDocument.Open(pdf);
        var page = Assert.Single(document.GetPages());
        Assert.Single(page.GetImages());
        Assert.Contains("http://localhost:5180/verify/ABCDEFGHJKMN", string.Join(' ', page.GetWords().Select(w => w.Text)),
            StringComparison.Ordinal);
    }
}
