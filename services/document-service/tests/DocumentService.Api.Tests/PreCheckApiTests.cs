using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using DocumentService.Api.Documents;
using DocumentService.Api.PreCheck;
using DocumentService.Api.Tests.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace DocumentService.Api.Tests;

/// <summary>Upload → analysis (as after case.submitted) → report for the clerk, against real PostgreSQL and MinIO.</summary>
[Collection(DocumentServiceFixtureGroup.Name)]
public sealed class PreCheckApiTests(DocumentServiceFactory factory)
{
    private const string IdCardText = """
        ROMANIA
        CARTE DE IDENTITATE / IDENTITY CARD
        Nume / Last name: POPESCU
        Prenume / First name: ION
        CNP 1960101330019
        Valabilitate: 12.05.2016 - 12.05.2026
        """;

    private static readonly byte[] Png = TestImages.Png;

    [Fact]
    public async Task ReportComparesTheDocumentWithTheForm()
    {
        var (caseId, clerk) = await SubmittedCaseWithIdCardAsync("citizen-pc-1", "clerk-pc-1", new { cnp = "1960101330019" });

        var report = await clerk.GetFromJsonAsync<PreCheckReport>(Report(caseId));

        var document = Assert.Single(report!.Documents);
        Assert.Equal("COMPLETED", document.Status);
        Assert.Equal("ID_CARD", document.DetectedType);
        Assert.Equal("heuristic", document.Classifier);
        Assert.Contains(new Finding("TYPE_MATCH", "INFO"), document.Findings);
        Assert.Contains(new Finding("NUMBER_MATCH", "INFO", "cnp"), document.Findings);
        // Valid until 12.05.2026, the case was submitted on 1.12.2026.
        Assert.Contains(new Finding("EXPIRED", "WARNING"), document.Findings);
        Assert.Equal("NEEDS_ATTENTION", report.Status);
        Assert.Equal(1, report.WarningCount);
    }

    [Fact]
    public async Task ADifferentCnpInTheFormIsReported()
    {
        var (caseId, clerk) = await SubmittedCaseWithIdCardAsync("citizen-pc-2", "clerk-pc-2", new { cnp = "2850505330011" });

        var report = await clerk.GetFromJsonAsync<PreCheckReport>(Report(caseId));

        Assert.Contains(new Finding("NUMBER_NOT_FOUND", "WARNING", "cnp"), Assert.Single(report!.Documents).Findings);
    }

    [Fact]
    public async Task OnlyConclusionsAndFingerprintsAreStored()
    {
        var (caseId, _) = await SubmittedCaseWithIdCardAsync("citizen-pc-3", "clerk-pc-3", new { cnp = "1960101330019" });

        await using var scope = factory.Services.CreateAsyncScope();
        var analysis = await scope.ServiceProvider.GetRequiredService<DocumentsDbContext>()
            .Analyses.AsNoTracking().SingleAsync(a => a.CaseId == caseId);
        Assert.DoesNotContain("1960101330019", analysis.NumberFingerprints);
        Assert.Contains(FieldExtractor.Fingerprint("1960101330019", DocumentServiceFactory.HashKey), analysis.NumberFingerprints);
        Assert.True(analysis.ApplicantNameFound);
    }

    [Fact]
    public async Task TheSubmittedEventLocksAFileUploadedAfterTheLockCall()
    {
        // The upload passed while the case was still a draft, after case-service had called /lock.
        var (caseId, _) = await SubmittedCaseWithIdCardAsync("citizen-pc-late", "clerk-pc-late", new { });

        await using var scope = factory.Services.CreateAsyncScope();
        var documents = await scope.ServiceProvider.GetRequiredService<DocumentsDbContext>()
            .Documents.AsNoTracking().Where(d => d.CaseId == caseId).ToListAsync();
        Assert.All(documents, d => Assert.True(d.Locked));
    }

    [Fact]
    public async Task AnalyzingTwiceChangesNothing()
    {
        var (caseId, _) = await SubmittedCaseWithIdCardAsync("citizen-pc-4", "clerk-pc-4", new { });

        await using var scope = factory.Services.CreateAsyncScope();
        var analyzed = await scope.ServiceProvider.GetRequiredService<DocumentAnalyzer>()
            .AnalyzeCaseAsync(caseId, "Ion Popescu", CancellationToken.None);

        Assert.Equal(0, analyzed);
    }

    [Fact]
    public async Task ReportIsPendingBeforeTheAnalysisAndHiddenFromOtherDepartments()
    {
        var caseId = factory.Cases.NewCase("citizen-pc-5");
        await UploadIdCardAsync(caseId, "citizen-pc-5");
        factory.Cases.GrantStaffAccess(caseId, "clerk-pc-5");
        using var clerk = factory.ClientFor("clerk-pc-5", "CLERK");
        using var other = factory.ClientFor("clerk-elsewhere", "CLERK");

        var report = await clerk.GetFromJsonAsync<PreCheckReport>(Report(caseId));
        using var hidden = await other.GetAsync(Report(caseId));

        Assert.Equal("PENDING", report!.Status);
        Assert.Equal(HttpStatusCode.NotFound, hidden.StatusCode);
    }

    [Fact]
    public async Task CopilotListsWhatTheClerkShouldCheck()
    {
        var (caseId, clerk) = await SubmittedCaseWithIdCardAsync("citizen-pc-copilot", "clerk-pc-copilot", new { cnp = "1960101330019" });

        var copilot = await clerk.GetFromJsonAsync<DocumentService.Api.Copilot.CopilotResponse>(
            new Uri($"/api/staff/copilot?caseId={caseId}&language=en", UriKind.Relative));

        // Without an API key the points come alone, for the UI to word; the expired card is the only problem.
        Assert.Equal("rules", copilot!.Source);
        Assert.Null(copilot.Draft);
        Assert.Equal(new DocumentService.Api.Copilot.CopilotPoint("EXPIRED", "ID_CARD", null, "buletin.png"), Assert.Single(copilot.Points));
    }

    [Fact]
    public async Task CopilotIsNotFoundForAnotherDepartment()
    {
        var (caseId, _) = await SubmittedCaseWithIdCardAsync("citizen-pc-copilot-2", "clerk-pc-copilot-2", new { cnp = "1960101330019" });
        using var outsider = factory.ClientFor("clerk-elsewhere", "CLERK");

        using var response = await outsider.GetAsync(new Uri($"/api/staff/copilot?caseId={caseId}", UriKind.Relative));

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    private static Uri Report(Guid caseId) => new($"/api/staff/documents/pre-check?caseId={caseId}", UriKind.Relative);

    /// <summary>The object store, failing the first reads as when MinIO is restarting.</summary>
    private sealed class FlakyStorage(IDocumentStorage storage, int failures) : IDocumentStorage
    {
        private int _failures = failures;

        public Task PutAsync(string key, Stream content, string contentType, CancellationToken ct) =>
            storage.PutAsync(key, content, contentType, ct);

        public Task<Stream> GetAsync(string key, CancellationToken ct) =>
            _failures-- > 0 ? throw new HttpRequestException("Connection refused") : storage.GetAsync(key, ct);

        public Task DeleteAsync(string key, CancellationToken ct) => storage.DeleteAsync(key, ct);
    }

    [Fact]
    public async Task AStorageOutageIsTriedAgainInsteadOfRecordedAsAFailedAnalysis()
    {
        var caseId = factory.Cases.NewCase("citizen-pc-outage");
        await UploadIdCardAsync(caseId, "citizen-pc-outage");
        factory.Ocr.Text = IdCardText;
        await using var scope = factory.Services.CreateAsyncScope();
        var storage = new FlakyStorage(scope.ServiceProvider.GetRequiredService<IDocumentStorage>(), failures: 1);
        var analyzer = ActivatorUtilities.CreateInstance<DocumentAnalyzer>(scope.ServiceProvider, storage);

        // The consumer tries the handler again (Retry); the document must still be waiting for its analysis.
        await Assert.ThrowsAsync<HttpRequestException>(() => analyzer.AnalyzeCaseAsync(caseId, "Ion Popescu", CancellationToken.None));
        await analyzer.AnalyzeCaseAsync(caseId, "Ion Popescu", CancellationToken.None);

        var db = scope.ServiceProvider.GetRequiredService<DocumentsDbContext>();
        var analysis = await db.Analyses.AsNoTracking().SingleAsync(a => a.CaseId == caseId);
        Assert.Equal(AnalysisStatus.Completed, analysis.Status);
    }

    [Fact]
    public async Task AFileMissingFromStorageFailsItsAnalysisAndTheOthersGoOn()
    {
        var caseId = factory.Cases.NewCase("citizen-pc-missing");
        await UploadIdCardAsync(caseId, "citizen-pc-missing");
        await UploadIdCardAsync(caseId, "citizen-pc-missing");
        factory.Ocr.Text = IdCardText;
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<DocumentsDbContext>();
        var first = await db.Documents.AsNoTracking().Where(d => d.CaseId == caseId).OrderBy(d => d.UploadedAt).FirstAsync();
        using (var s3 = factory.CreateS3Client())
        {
            await s3.DeleteObjectAsync(DocumentServiceFactory.Bucket, first.ObjectKey);
        }

        await scope.ServiceProvider.GetRequiredService<DocumentAnalyzer>()
            .AnalyzeCaseAsync(caseId, "Ion Popescu", CancellationToken.None);

        var analyses = await db.Analyses.AsNoTracking().Where(a => a.CaseId == caseId).ToListAsync();
        Assert.Equal(AnalysisStatus.Failed, analyses.Single(a => a.DocumentId == first.Id).Status);
        Assert.Equal(AnalysisStatus.Completed, analyses.Single(a => a.DocumentId != first.Id).Status);
    }

    private async Task<(Guid CaseId, HttpClient Clerk)> SubmittedCaseWithIdCardAsync(string citizen, string clerk, object form)
    {
        var caseId = factory.Cases.NewCase(citizen);
        factory.Cases.SetForm(caseId, form);
        factory.Cases.GrantStaffAccess(caseId, clerk);
        await UploadIdCardAsync(caseId, citizen);

        factory.Ocr.Text = IdCardText;
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            await scope.ServiceProvider.GetRequiredService<DocumentAnalyzer>()
                .AnalyzeCaseAsync(caseId, "Ion Popescu", CancellationToken.None);
        }

        return (caseId, factory.ClientFor(clerk, "CLERK"));
    }

    private async Task UploadIdCardAsync(Guid caseId, string citizen)
    {
        using var client = factory.ClientFor(citizen, "CITIZEN");
        var file = new ByteArrayContent(Png);
        file.Headers.ContentType = new MediaTypeHeaderValue("image/png");
        using var form = new MultipartFormDataContent
        {
            { new StringContent(caseId.ToString()), "caseId" },
            { new StringContent("ID_CARD"), "documentType" },
            { file, "file", "buletin.png" },
        };
        using var response = await client.PostAsync(new Uri("/api/documents", UriKind.Relative), form);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
    }
}
