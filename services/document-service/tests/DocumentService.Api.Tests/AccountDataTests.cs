using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using DocumentService.Api.Documents;
using DocumentService.Api.Dossiers;
using DocumentService.Api.Privacy;
using DocumentService.Api.Tests.Infrastructure;
using Microsoft.Extensions.DependencyInjection;

namespace DocumentService.Api.Tests;

/// <summary>A citizen's copy of their documents and applications, and their erasure on account.erased (ADR 0023).</summary>
[Collection(DocumentServiceFixtureGroup.Name)]
public sealed class AccountDataTests(DocumentServiceFactory factory)
{
    private static readonly byte[] Png = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0];

    [Fact]
    public async Task ErasureKeepsTheDocumentsOfSubmittedRequestsOnly()
    {
        const string me = "citizen-gdpr";
        using var citizen = factory.ClientFor(me, "CITIZEN");
        var submitted = factory.Cases.NewCase(me);
        var draft = factory.Cases.NewCase(me);
        await UploadAsync(citizen, submitted);
        await UploadAsync(citizen, draft);
        using (var locked = await citizen.PostAsJsonAsync(new Uri("/api/documents/lock", UriKind.Relative), new LockRequest(submitted)))
        {
            Assert.Equal(HttpStatusCode.NoContent, locked.StatusCode);
        }

        var application = await ApplyWithAFileAsync(citizen);

        var before = await citizen.GetFromJsonAsync<DocumentExport>(new Uri("/api/me/export", UriKind.Relative));
        Assert.Equal(2, before!.Documents.Count);
        var exported = Assert.Single(before.JobApplications);
        Assert.Equal(application, exported.Id);
        Assert.Equal("Carte de identitate", Assert.Single(exported.Files).Requirement);

        await EraseAsync(me);
        await EraseAsync(me); // a redelivered event changes nothing

        var after = await citizen.GetFromJsonAsync<DocumentExport>(new Uri("/api/me/export", UriKind.Relative));
        var kept = Assert.Single(after!.Documents);
        Assert.Equal(submitted, kept.CaseId);
        Assert.Empty(after.JobApplications);
    }

    [Fact]
    public async Task TheExportNeedsASignedInUser()
    {
        using var anonymous = factory.CreateClient();
        using var response = await anonymous.GetAsync(new Uri("/api/me/export", UriKind.Relative));
        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    private async Task EraseAsync(string userId)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        await scope.ServiceProvider.GetRequiredService<AccountEraser>().EraseAsync(userId, CancellationToken.None);
    }

    private static async Task UploadAsync(HttpClient citizen, Guid caseId)
    {
        var file = new ByteArrayContent(Png);
        file.Headers.ContentType = new MediaTypeHeaderValue("image/png");
        using var form = new MultipartFormDataContent
        {
            { new StringContent(caseId.ToString()), "caseId" },
            { new StringContent("ID_CARD"), "documentType" },
            { file, "file", "id.png" },
        };
        using var response = await citizen.PostAsync(new Uri("/api/documents", UriKind.Relative), form);
        response.EnsureSuccessStatusCode();
    }

    /// <summary>A published dossier with one requirement, and the citizen's application with one file.</summary>
    private async Task<Guid> ApplyWithAFileAsync(HttpClient citizen)
    {
        using var employer = factory.ClientFor("employer-gdpr", "EMPLOYER");
        var requirement = new RequirementInput("Carte de identitate", DossierKinds.IdCard, true, null, false, null, false, null);
        using var created = await employer.PostAsJsonAsync(new Uri("/api/employer/dossiers", UriKind.Relative),
            new DossierInput("Nordic Services SRL", "Operator", null, null, [requirement]));
        var dossier = (await created.Content.ReadFromJsonAsync<EmployerDossierResponse>())!;
        using (var published = await employer.PostAsync(new Uri($"/api/employer/dossiers/{dossier.Id}/publish", UriKind.Relative), null))
        {
            published.EnsureSuccessStatusCode();
        }

        using var applied = await citizen.PostAsJsonAsync(new Uri("/api/dossier-applications", UriKind.Relative), new ApplyRequest(dossier.Code));
        var application = (await applied.Content.ReadFromJsonAsync<ApplicationResponse>())!;
        var file = new ByteArrayContent(Png);
        file.Headers.ContentType = new MediaTypeHeaderValue("image/png");
        using var form = new MultipartFormDataContent
        {
            { new StringContent(dossier.Requirements.Single().Id.ToString()), "requirementId" },
            { file, "file", "scan.png" },
        };
        using var uploaded = await citizen.PostAsync(new Uri($"/api/dossier-applications/{application.Id}/files", UriKind.Relative), form);
        uploaded.EnsureSuccessStatusCode();
        return application.Id;
    }
}
