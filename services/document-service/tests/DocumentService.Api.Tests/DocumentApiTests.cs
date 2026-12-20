using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using DocumentService.Api.Documents;
using DocumentService.Api.Tests.Infrastructure;
using Microsoft.Extensions.DependencyInjection;

namespace DocumentService.Api.Tests;

[Collection(DocumentServiceFixtureGroup.Name)]
public sealed class DocumentApiTests(DocumentServiceFactory factory)
{
    private static readonly byte[] PdfBytes = "%PDF-1.7\n%test document\n"u8.ToArray();
    private static readonly byte[] PngBytes = TestImages.Png;
    private static readonly byte[] ExeBytes = [0x4D, 0x5A, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00];

    private static MultipartFormDataContent Form(Guid caseId, string documentType, byte[] bytes, string fileName, string declaredType)
    {
        var file = new ByteArrayContent(bytes);
        file.Headers.ContentType = new MediaTypeHeaderValue(declaredType);
        return new MultipartFormDataContent
        {
            { new StringContent(caseId.ToString()), "caseId" },
            { new StringContent(documentType), "documentType" },
            { file, "file", fileName },
        };
    }

    private static async Task<string?> ErrorCode(HttpResponseMessage response)
    {
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return json.RootElement.GetProperty("errors")[0].GetProperty("code").GetString();
    }

    [Fact]
    public async Task ACaseHoldsAtMostTwentyFilesAndUploadsAreRateLimited()
    {
        var caseId = factory.Cases.NewCase("citizen-many-files");
        using var client = factory.ClientFor("citizen-many-files", "CITIZEN");
        var statuses = new List<HttpStatusCode>();
        string? overCap = null;
        var clock = System.Diagnostics.Stopwatch.StartNew();

        for (var i = 0; i < DocumentEndpoints.UploadsPerMinute; i++)
        {
            using var upload = await client.PostAsync(new Uri("/api/documents", UriKind.Relative),
                Form(caseId, "ID_CARD", PdfBytes, $"file{i}.pdf", "application/pdf"));
            statuses.Add(upload.StatusCode);
            if (i == DocumentEndpoints.MaxDocumentsPerCase)
            {
                overCap = await ErrorCode(upload);
            }
        }

        using var tooFast = await client.PostAsync(new Uri("/api/documents", UriKind.Relative),
            Form(caseId, "ID_CARD", PdfBytes, "again.pdf", "application/pdf"));

        Assert.Equal(DocumentEndpoints.MaxDocumentsPerCase, statuses.Count(s => s == HttpStatusCode.Created));
        Assert.All(statuses.Skip(DocumentEndpoints.MaxDocumentsPerCase), s => Assert.Equal(HttpStatusCode.UnprocessableEntity, s));
        Assert.Equal("TOO_MANY_DOCUMENTS", overCap);
        if (clock.Elapsed < TimeSpan.FromSeconds(50))
        {
            // Same one-minute window (a very slow run may have started a new one).
            Assert.Equal(HttpStatusCode.TooManyRequests, tooFast.StatusCode);
            using var problem = JsonDocument.Parse(await tooFast.Content.ReadAsStringAsync());
            Assert.Equal("TOO_MANY_REQUESTS", problem.RootElement.GetProperty("code").GetString());
        }
    }

    [Fact]
    public async Task ARequestForInformationTakesANewFileAfterTwentySubmittedOnes()
    {
        var caseId = factory.Cases.NewCase("citizen-full-case");
        using var client = factory.ClientFor("citizen-full-case", "CITIZEN");
        for (var i = 0; i < DocumentEndpoints.MaxDocumentsPerCase; i++)
        {
            using var upload = await client.PostAsync(new Uri("/api/documents", UriKind.Relative),
                Form(caseId, "ID_CARD", PdfBytes, $"file{i}.pdf", "application/pdf"));
            Assert.Equal(HttpStatusCode.Created, upload.StatusCode);
        }

        // Submitted: the files are locked and cannot be deleted. Then the clerk asks for one more document.
        using (var locked = await client.PostAsJsonAsync(new Uri("/api/documents/lock", UriKind.Relative), new LockRequest(caseId)))
        {
            Assert.Equal(HttpStatusCode.NoContent, locked.StatusCode);
        }

        factory.Cases.SetStatus(caseId, "NEEDS_INFO");

        using var requested = await client.PostAsync(new Uri("/api/documents", UriKind.Relative),
            Form(caseId, "ID_CARD", PdfBytes, "requested.pdf", "application/pdf"));
        Assert.Equal(HttpStatusCode.Created, requested.StatusCode);
    }

    [Fact]
    public async Task LockingTheirOwnFilesDoesNotLetACitizenPastTheCap()
    {
        var caseId = factory.Cases.NewCase("citizen-self-lock");
        using var client = factory.ClientFor("citizen-self-lock", "CITIZEN");
        for (var i = 0; i < DocumentEndpoints.MaxDocumentsPerCase; i++)
        {
            using var upload = await client.PostAsync(new Uri("/api/documents", UriKind.Relative),
                Form(caseId, "ID_CARD", PdfBytes, $"file{i}.pdf", "application/pdf"));
            Assert.Equal(HttpStatusCode.Created, upload.StatusCode);
        }

        // The lock call is meant for case-service at submission, but it carries the citizen's own token.
        using (var locked = await client.PostAsJsonAsync(new Uri("/api/documents/lock", UriKind.Relative), new LockRequest(caseId)))
        {
            Assert.Equal(HttpStatusCode.NoContent, locked.StatusCode);
        }

        // Repeating that (the upload rate only slows it down) fills the case up to the total.
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<DocumentsDbContext>();
            for (var i = DocumentEndpoints.MaxDocumentsPerCase; i < DocumentEndpoints.MaxDocumentsPerCaseInTotal; i++)
            {
                var id = Guid.NewGuid();
                db.Documents.Add(new StoredDocument
                {
                    Id = id, CaseId = caseId, OwnerId = "citizen-self-lock", DocumentType = "ID_CARD",
                    FileName = $"file{i}.pdf", ContentType = "application/pdf", SizeBytes = PdfBytes.Length,
                    Sha256 = "0", ObjectKey = $"cases/{caseId}/{id}", Locked = true, UploadedAt = DateTimeOffset.UtcNow,
                });
            }

            await db.SaveChangesAsync();
        }

        using var oneMore = await client.PostAsync(new Uri("/api/documents", UriKind.Relative),
            Form(caseId, "ID_CARD", PdfBytes, "one-more.pdf", "application/pdf"));

        Assert.Equal(HttpStatusCode.UnprocessableEntity, oneMore.StatusCode);
        Assert.Equal("TOO_MANY_DOCUMENTS", await ErrorCode(oneMore));
    }

    [Fact]
    public async Task CitizenUploadsListsDownloadsAndDeletesADocument()
    {
        var caseId = factory.Cases.NewCase("citizen-1");
        using var client = factory.ClientFor("citizen-1", "CITIZEN");

        using var upload = await client.PostAsync(new Uri("/api/documents", UriKind.Relative),
            Form(caseId, "ID_CARD", PdfBytes, "buletin.pdf", "application/pdf"));
        Assert.Equal(HttpStatusCode.Created, upload.StatusCode);
        var created = await upload.Content.ReadFromJsonAsync<DocumentResponse>();
        Assert.NotNull(created);
        Assert.Equal("application/pdf", created.ContentType);
        Assert.Equal(PdfBytes.Length, created.SizeBytes);

        var list = await client.GetFromJsonAsync<List<DocumentResponse>>(new Uri($"/api/documents?caseId={caseId}", UriKind.Relative));
        Assert.Single(list!);

        var content = await client.GetByteArrayAsync(new Uri($"/api/documents/{created.Id}/content", UriKind.Relative));
        Assert.Equal(PdfBytes, content);

        using var delete = await client.DeleteAsync(new Uri($"/api/documents/{created.Id}", UriKind.Relative));
        Assert.Equal(HttpStatusCode.NoContent, delete.StatusCode);
        var after = await client.GetFromJsonAsync<List<DocumentResponse>>(new Uri($"/api/documents?caseId={caseId}", UriKind.Relative));
        Assert.Empty(after!);
    }

    [Fact]
    public async Task ARenamedExecutableIsRejectedEvenIfItClaimsToBeAPdf()
    {
        var caseId = factory.Cases.NewCase("citizen-2");
        using var client = factory.ClientFor("citizen-2", "CITIZEN");

        using var response = await client.PostAsync(new Uri("/api/documents", UriKind.Relative),
            Form(caseId, "ID_CARD", ExeBytes, "buletin.pdf", "application/pdf"));

        Assert.Equal(HttpStatusCode.UnprocessableEntity, response.StatusCode);
        Assert.Equal("UNSUPPORTED_FILE_TYPE", await ErrorCode(response));
    }

    [Fact]
    public async Task DocumentTypeRulesComeFromTheRequestType()
    {
        var caseId = factory.Cases.NewCase("citizen-3");
        using var client = factory.ClientFor("citizen-3", "CITIZEN");

        // PHOTO only accepts images.
        using var pdfAsPhoto = await client.PostAsync(new Uri("/api/documents", UriKind.Relative),
            Form(caseId, "PHOTO", PdfBytes, "a.pdf", "application/pdf"));
        Assert.Equal("UNSUPPORTED_FILE_TYPE", await ErrorCode(pdfAsPhoto));

        using var unknownType = await client.PostAsync(new Uri("/api/documents", UriKind.Relative),
            Form(caseId, "PASSPORT", PdfBytes, "a.pdf", "application/pdf"));
        Assert.Equal("UNKNOWN_DOCUMENT_TYPE", await ErrorCode(unknownType));

        // Limit for this type is 1 MB.
        var big = new byte[(1024 * 1024) + 1];
        PngBytes.CopyTo(big, 0);
        using var tooBig = await client.PostAsync(new Uri("/api/documents", UriKind.Relative),
            Form(caseId, "PHOTO", big, "big.png", "image/png"));
        Assert.Equal("FILE_TOO_LARGE", await ErrorCode(tooBig));

        using var ok = await client.PostAsync(new Uri("/api/documents", UriKind.Relative),
            Form(caseId, "PHOTO", PngBytes, "groapa.png", "image/png"));
        Assert.Equal(HttpStatusCode.Created, ok.StatusCode);
    }

    [Fact]
    public async Task CitizensCannotTouchOtherCitizensCasesOrDocuments()
    {
        var caseId = factory.Cases.NewCase("owner");
        using var owner = factory.ClientFor("owner", "CITIZEN");
        using var intruder = factory.ClientFor("intruder", "CITIZEN");

        using var upload = await owner.PostAsync(new Uri("/api/documents", UriKind.Relative),
            Form(caseId, "ID_CARD", PdfBytes, "a.pdf", "application/pdf"));
        var document = await upload.Content.ReadFromJsonAsync<DocumentResponse>();

        using var foreignUpload = await intruder.PostAsync(new Uri("/api/documents", UriKind.Relative),
            Form(caseId, "ID_CARD", PdfBytes, "a.pdf", "application/pdf"));
        Assert.Equal(HttpStatusCode.NotFound, foreignUpload.StatusCode);

        var list = await intruder.GetFromJsonAsync<List<DocumentResponse>>(new Uri($"/api/documents?caseId={caseId}", UriKind.Relative));
        Assert.Empty(list!);

        using var download = await intruder.GetAsync(new Uri($"/api/documents/{document!.Id}/content", UriKind.Relative));
        Assert.Equal(HttpStatusCode.NotFound, download.StatusCode);

        using var delete = await intruder.DeleteAsync(new Uri($"/api/documents/{document.Id}", UriKind.Relative));
        Assert.Equal(HttpStatusCode.NotFound, delete.StatusCode);
    }

    [Fact]
    public async Task LockedDocumentsCannotBeDeletedAndSubmittedCasesAcceptNoUploads()
    {
        var caseId = factory.Cases.NewCase("citizen-4");
        using var client = factory.ClientFor("citizen-4", "CITIZEN");
        using var upload = await client.PostAsync(new Uri("/api/documents", UriKind.Relative),
            Form(caseId, "ID_CARD", PdfBytes, "a.pdf", "application/pdf"));
        var document = await upload.Content.ReadFromJsonAsync<DocumentResponse>();

        using var lockResponse = await client.PostAsJsonAsync(new Uri("/api/documents/lock", UriKind.Relative), new LockRequest(caseId));
        Assert.Equal(HttpStatusCode.NoContent, lockResponse.StatusCode);

        using var delete = await client.DeleteAsync(new Uri($"/api/documents/{document!.Id}", UriKind.Relative));
        Assert.Equal(HttpStatusCode.Conflict, delete.StatusCode);

        var submittedCase = factory.Cases.NewCase("citizen-4", status: "SUBMITTED");
        using var late = await client.PostAsync(new Uri("/api/documents", UriKind.Relative),
            Form(submittedCase, "ID_CARD", PdfBytes, "a.pdf", "application/pdf"));
        Assert.Equal("CASE_NOT_EDITABLE", await ErrorCode(late));
    }

    [Fact]
    public async Task OnlyAuthenticatedCitizensCanUseTheApi()
    {
        using var anonymous = factory.CreateClient();
        using var noAuth = await anonymous.GetAsync(new Uri($"/api/documents?caseId={Guid.NewGuid()}", UriKind.Relative));
        Assert.Equal(HttpStatusCode.Unauthorized, noAuth.StatusCode);

        using var clerk = factory.ClientFor("clerk-1", "CLERK");
        using var forbidden = await clerk.GetAsync(new Uri($"/api/documents?caseId={Guid.NewGuid()}", UriKind.Relative));
        Assert.Equal(HttpStatusCode.Forbidden, forbidden.StatusCode);
    }

    [Fact]
    public async Task UploadedObjectIsStoredInTheBucket()
    {
        var caseId = factory.Cases.NewCase("citizen-5");
        using var client = factory.ClientFor("citizen-5", "CITIZEN");
        using var upload = await client.PostAsync(new Uri("/api/documents", UriKind.Relative),
            Form(caseId, "ID_CARD", PdfBytes, "a.pdf", "application/pdf"));
        var document = await upload.Content.ReadFromJsonAsync<DocumentResponse>();

        using var s3 = factory.CreateS3Client();
        var metadata = await s3.GetObjectMetadataAsync(DocumentServiceFactory.Bucket, $"cases/{caseId}/{document!.Id}");
        Assert.Equal(PdfBytes.Length, metadata.ContentLength);
    }
}
