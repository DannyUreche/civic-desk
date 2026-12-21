using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using DocumentService.Api.Documents;
using DocumentService.Api.Dossiers;
using DocumentService.Api.Tests.Infrastructure;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace DocumentService.Api.Tests;

/// <summary>Employer publishes a dossier, a candidate fills it, the agent checks each file (ADR 0018).</summary>
[Collection(DocumentServiceFixtureGroup.Name)]
public sealed class DossierApiTests(DocumentServiceFactory factory)
{
    private static readonly byte[] Png = TestImages.Png;

    private static readonly DateOnly Today = DateOnly.FromDateTime(DateTime.UtcNow);

    private static string D(DateOnly date) => date.ToString("dd.MM.yyyy", System.Globalization.CultureInfo.InvariantCulture);

    private static DossierInput Input(params RequirementInput[] requirements) =>
        new("Nordic Services SRL", "Operator call-center", "Program de 8 ore.", Today.AddDays(20), [.. requirements]);

    private static readonly RequirementInput IdCard =
        new("Carte de identitate", DossierKinds.IdCard, true, null, true, null, true, "Față și verso.");

    private static readonly RequirementInput Medical =
        new("Adeverință medicală", DossierKinds.MedicalCertificate, true, 3, false, null, false, null);

    private static readonly RequirementInput Cv = new("CV", DossierKinds.Cv, false, null, false, 2, false, null);

    [Fact]
    public async Task ADraftIsPrivateUntilPublished()
    {
        using var employer = Employer("employer-d1");
        var dossier = await CreateAsync(employer, Input(IdCard, Cv));
        using var anonymous = factory.CreateClient();

        using var beforePublishing = await anonymous.GetAsync(new Uri($"/api/public/dossiers/{dossier.Code}", UriKind.Relative));
        await PublishAsync(employer, dossier.Id);
        var published = await anonymous.GetFromJsonAsync<PublicDossierResponse>(new Uri($"/api/public/dossiers/{dossier.Code}", UriKind.Relative));
        var list = await anonymous.GetFromJsonAsync<List<PublicDossierResponse>>(new Uri("/api/public/dossiers", UriKind.Relative));

        Assert.Equal(HttpStatusCode.NotFound, beforePublishing.StatusCode);
        Assert.True(published!.Open);
        Assert.Equal(["Carte de identitate", "CV"], published.Requirements.Select(r => r.Name));
        Assert.Contains(list!, d => d.Code == dossier.Code);
    }

    [Fact]
    public async Task TheAgentChecksEachFileAndTheEmployerSeesTheApplicationOnceSubmitted()
    {
        using var employer = Employer("employer-d2");
        var dossier = await CreateAsync(employer, Input(IdCard, Medical, Cv));
        await PublishAsync(employer, dossier.Id);
        using var candidate = Candidate("citizen-d2", "Ion Popescu");
        var application = await ApplyAsync(candidate, dossier.Code);

        factory.Ocr.Text = $"ROMANIA\nCARTE DE IDENTITATE\nPOPESCU ION\nValabilitate {D(Today.AddYears(-2))} - {D(Today.AddYears(5))}";
        await UploadAsync(candidate, application.Id, Requirement(dossier, IdCard));
        factory.Ocr.Text = $"ADEVERINTA MEDICALA\nApt de munca\nData: {D(Today.AddMonths(-5))}";
        var checkedApplication = await UploadAsync(candidate, application.Id, Requirement(dossier, Medical));

        var id = Item(checkedApplication, IdCard);
        var medical = Item(checkedApplication, Medical);
        Assert.Equal("OK", id.State);
        Assert.Contains(id.File!.Findings, f => f.Code == "VALID_UNTIL");
        Assert.Equal("ERROR", medical.State);
        Assert.Contains(medical.File!.Findings, f => f is { Code: "TOO_OLD", Limit: 3 });
        Assert.Equal("EMPTY", Item(checkedApplication, Cv).State);
        Assert.Equal(new ApplicationSummary(2, 1, 0, 1, 0, 50, true), checkedApplication.Summary);

        // Nothing is visible to the employer before the candidate submits.
        var before = await employer.GetFromJsonAsync<List<ApplicationListItem>>(Applications(dossier.Id));
        using var submit = await candidate.PostAsync(new Uri($"/api/dossier-applications/{application.Id}/submit", UriKind.Relative), null);
        var after = await employer.GetFromJsonAsync<List<ApplicationListItem>>(Applications(dossier.Id));
        var seen = await employer.GetFromJsonAsync<ApplicationResponse>(new Uri($"/api/employer/applications/{application.Id}", UriKind.Relative));
        using var download = await employer.GetAsync(
            new Uri($"/api/employer/applications/{application.Id}/files/{id.File.Id}/content", UriKind.Relative));

        Assert.Empty(before!);
        Assert.Equal(HttpStatusCode.OK, submit.StatusCode);
        Assert.Equal("Ion Popescu", Assert.Single(after!).ApplicantName);
        Assert.Equal("SUBMITTED", seen!.Status);
        Assert.Equal(Png, await download.Content.ReadAsByteArrayAsync());
    }

    [Fact]
    public async Task ASubmittedApplicationNeedsEveryRequiredDocumentAndThenNoLongerChanges()
    {
        using var employer = Employer("employer-d3");
        var dossier = await CreateAsync(employer, Input(IdCard, Medical));
        await PublishAsync(employer, dossier.Id);
        using var candidate = Candidate("citizen-d3", "Maria Ionescu");
        var application = await ApplyAsync(candidate, dossier.Code);
        factory.Ocr.Text = "CARTE DE IDENTITATE";
        await UploadAsync(candidate, application.Id, Requirement(dossier, IdCard));

        using var incomplete = await candidate.PostAsync(new Uri($"/api/dossier-applications/{application.Id}/submit", UriKind.Relative), null);
        await UploadAsync(candidate, application.Id, Requirement(dossier, Medical));
        using var submitted = await candidate.PostAsync(new Uri($"/api/dossier-applications/{application.Id}/submit", UriKind.Relative), null);
        using var lateUpload = await PostFileAsync(candidate, application.Id, Requirement(dossier, Medical));

        Assert.Equal(HttpStatusCode.Conflict, incomplete.StatusCode);
        Assert.Equal("DOSSIER_INCOMPLETE", await CodeAsync(incomplete));
        Assert.Equal(HttpStatusCode.OK, submitted.StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, lateUpload.StatusCode);
        Assert.Equal("APPLICATION_SUBMITTED", await CodeAsync(lateUpload));
    }

    [Fact]
    public async Task ANewUploadReplacesTheFileAndApplyingTwiceReturnsTheSameApplication()
    {
        using var employer = Employer("employer-d4");
        var dossier = await CreateAsync(employer, Input(Medical));
        await PublishAsync(employer, dossier.Id);
        using var candidate = Candidate("citizen-d4", "Ion Popescu");
        var application = await ApplyAsync(candidate, dossier.Code);

        factory.Ocr.Text = $"ADEVERINTA MEDICALA\nApt de munca\nData: {D(Today.AddMonths(-6))}";
        await UploadAsync(candidate, application.Id, Requirement(dossier, Medical));
        factory.Ocr.Text = $"ADEVERINTA MEDICALA\nApt de munca\nData: {D(Today.AddDays(-3))}";
        var replaced = await UploadAsync(candidate, application.Id, Requirement(dossier, Medical));
        using var again = await candidate.PostAsJsonAsync(new Uri("/api/dossier-applications", UriKind.Relative), new ApplyRequest(dossier.Code));

        Assert.Equal("OK", Assert.Single(replaced.Items).State);
        Assert.Equal(HttpStatusCode.OK, again.StatusCode);
        Assert.Equal(application.Id, (await again.Content.ReadFromJsonAsync<ApplicationResponse>())!.Id);
    }

    [Fact]
    public async Task ApplyingAndUploadingSeveralTimesAtOnceKeepsOneApplicationAndOneFile()
    {
        // A double click on "apply" or on the upload button.
        using var employer = Employer("employer-d9");
        var dossier = await CreateAsync(employer, Input(Medical));
        await PublishAsync(employer, dossier.Id);
        using var candidate = Candidate("citizen-d9", "Ion Popescu");

        var applies = await Task.WhenAll(Enumerable.Range(0, 4).Select(_ =>
            candidate.PostAsJsonAsync(new Uri("/api/dossier-applications", UriKind.Relative), new ApplyRequest(dossier.Code))));
        Assert.All(applies, r => Assert.True(r.IsSuccessStatusCode, r.StatusCode.ToString()));
        var ids = await Task.WhenAll(applies.Select(async r => (await r.Content.ReadFromJsonAsync<ApplicationResponse>())!.Id));
        var applicationId = Assert.Single(ids.Distinct());

        factory.Ocr.Text = $"ADEVERINTA MEDICALA\nApt de munca\nData: {D(Today.AddDays(-3))}";
        var uploads = await Task.WhenAll(Enumerable.Range(0, 4).Select(_ =>
            PostFileAsync(candidate, applicationId, Requirement(dossier, Medical))));
        Assert.All(uploads, r => Assert.Equal(HttpStatusCode.OK, r.StatusCode));

        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<DocumentsDbContext>();
        Assert.Equal(1, await db.Files.CountAsync(f => f.ApplicationId == applicationId));
        foreach (var response in applies.Concat(uploads))
        {
            response.Dispose();
        }
    }

    [Fact]
    public async Task OtherPeopleSeeNotFound()
    {
        using var employer = Employer("employer-d5");
        var dossier = await CreateAsync(employer, Input(IdCard));
        await PublishAsync(employer, dossier.Id);
        using var candidate = Candidate("citizen-d5", "Ion Popescu");
        var application = await ApplyAsync(candidate, dossier.Code);
        using var otherEmployer = Employer("employer-elsewhere");
        using var otherCandidate = Candidate("citizen-elsewhere", "Ana Pop");

        using var foreignDossier = await otherEmployer.GetAsync(new Uri($"/api/employer/dossiers/{dossier.Id}", UriKind.Relative));
        using var foreignApplication = await otherCandidate.GetAsync(new Uri($"/api/dossier-applications/{application.Id}", UriKind.Relative));
        using var draftForEmployer = await employer.GetAsync(new Uri($"/api/employer/applications/{application.Id}", UriKind.Relative));
        using var citizenAsEmployer = await candidate.GetAsync(new Uri("/api/employer/dossiers", UriKind.Relative));

        Assert.Equal(HttpStatusCode.NotFound, foreignDossier.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, foreignApplication.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, draftForEmployer.StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, citizenAsEmployer.StatusCode);
    }

    [Fact]
    public async Task OnlyADraftCanBeEditedAndTheInputIsValidated()
    {
        using var employer = Employer("employer-d6");
        var dossier = await CreateAsync(employer, Input(IdCard));

        using var invalid = await employer.PostAsJsonAsync(new Uri("/api/employer/dossiers", UriKind.Relative),
            new DossierInput("", "Post", null, Today.AddDays(-1), [new RequirementInput("X", "PASSPORT_PHOTO", false, 0, false, null, false, null)]));
        using var edited = await employer.PutAsJsonAsync(new Uri($"/api/employer/dossiers/{dossier.Id}", UriKind.Relative), Input(IdCard, Cv));
        await PublishAsync(employer, dossier.Id);
        using var afterPublishing = await employer.PutAsJsonAsync(new Uri($"/api/employer/dossiers/{dossier.Id}", UriKind.Relative), Input(IdCard));

        Assert.Equal(HttpStatusCode.UnprocessableEntity, invalid.StatusCode);
        var errors = await ErrorsAsync(invalid);
        Assert.Contains(("organization", "REQUIRED"), errors);
        Assert.Contains(("deadline", "DEADLINE_IN_PAST"), errors);
        Assert.Contains(("requirements[0].kind", "INVALID_KIND"), errors);
        Assert.Contains(("requirements[0].maxAgeMonths", "OUT_OF_RANGE"), errors);
        Assert.Contains(("requirements", "NO_REQUIRED_DOCUMENT"), errors);
        Assert.Equal(2, (await edited.Content.ReadFromJsonAsync<EmployerDossierResponse>())!.Requirements.Count);
        Assert.Equal(HttpStatusCode.Conflict, afterPublishing.StatusCode);
    }

    // ---------------------------------------------------------------- helpers

    private HttpClient Employer(string id) => factory.ClientFor(id, "EMPLOYER");

    private HttpClient Candidate(string id, string name)
    {
        var client = factory.ClientFor(id, "CITIZEN");
        client.DefaultRequestHeaders.Add(TestAuthHandler.NameHeader, name);
        return client;
    }

    private static Uri Applications(Guid dossierId) => new($"/api/employer/dossiers/{dossierId}/applications", UriKind.Relative);

    private static async Task<EmployerDossierResponse> CreateAsync(HttpClient employer, DossierInput input)
    {
        using var response = await employer.PostAsJsonAsync(new Uri("/api/employer/dossiers", UriKind.Relative), input);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<EmployerDossierResponse>())!;
    }

    private static async Task PublishAsync(HttpClient employer, Guid id)
    {
        using var response = await employer.PostAsync(new Uri($"/api/employer/dossiers/{id}/publish", UriKind.Relative), null);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    private static async Task<ApplicationResponse> ApplyAsync(HttpClient candidate, string code)
    {
        using var response = await candidate.PostAsJsonAsync(new Uri("/api/dossier-applications", UriKind.Relative), new ApplyRequest(code));
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<ApplicationResponse>())!;
    }

    private static Guid Requirement(EmployerDossierResponse dossier, RequirementInput input) =>
        dossier.Requirements.Single(r => r.Name == input.Name).Id;

    private static ApplicationItem Item(ApplicationResponse application, RequirementInput input) =>
        application.Items.Single(i => i.Requirement.Name == input.Name);

    private static async Task<HttpResponseMessage> PostFileAsync(HttpClient candidate, Guid applicationId, Guid requirementId)
    {
        var file = new ByteArrayContent(Png);
        file.Headers.ContentType = new MediaTypeHeaderValue("image/png");
        using var form = new MultipartFormDataContent
        {
            { new StringContent(requirementId.ToString()), "requirementId" },
            { file, "file", "scan.png" },
        };
        return await candidate.PostAsync(new Uri($"/api/dossier-applications/{applicationId}/files", UriKind.Relative), form);
    }

    private static async Task<ApplicationResponse> UploadAsync(HttpClient candidate, Guid applicationId, Guid requirementId)
    {
        using var response = await PostFileAsync(candidate, applicationId, requirementId);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<ApplicationResponse>())!;
    }

    private static async Task<string?> CodeAsync(HttpResponseMessage response)
    {
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return json.RootElement.GetProperty("code").GetString();
    }

    private static async Task<List<(string, string)>> ErrorsAsync(HttpResponseMessage response)
    {
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return json.RootElement.GetProperty("errors").EnumerateArray()
            .Select(e => (e.GetProperty("field").GetString()!, e.GetProperty("code").GetString()!))
            .ToList();
    }
}
