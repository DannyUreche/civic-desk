using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using DocumentService.Api.Documents;
using DocumentService.Api.Tests.Infrastructure;

namespace DocumentService.Api.Tests;

[Collection(DocumentServiceFixtureGroup.Name)]
public sealed class StaffDocumentApiTests(DocumentServiceFactory factory)
{
    private static readonly byte[] PdfBytes = "%PDF-1.7\n%staff test\n"u8.ToArray();

    private async Task<DocumentResponse> UploadAsCitizen(Guid caseId, string citizen)
    {
        using var client = factory.ClientFor(citizen, "CITIZEN");
        var file = new ByteArrayContent(PdfBytes);
        file.Headers.ContentType = new MediaTypeHeaderValue("application/pdf");
        using var form = new MultipartFormDataContent
        {
            { new StringContent(caseId.ToString()), "caseId" },
            { new StringContent("ID_CARD"), "documentType" },
            { file, "file", "buletin.pdf" },
        };
        using var response = await client.PostAsync(new Uri("/api/documents", UriKind.Relative), form);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<DocumentResponse>())!;
    }

    [Fact]
    public async Task ClerkOfTheDepartmentReadsTheCitizensDocuments()
    {
        var caseId = factory.Cases.NewCase("citizen-staff-1");
        var document = await UploadAsCitizen(caseId, "citizen-staff-1");
        factory.Cases.GrantStaffAccess(caseId, "clerk-1");
        using var clerk = factory.ClientFor("clerk-1", "CLERK");

        var list = await clerk.GetFromJsonAsync<List<DocumentResponse>>(
            new Uri($"/api/staff/documents?caseId={caseId}", UriKind.Relative));
        Assert.Equal(document.Id, Assert.Single(list!).Id);

        var content = await clerk.GetByteArrayAsync(new Uri($"/api/staff/documents/{document.Id}/content", UriKind.Relative));
        Assert.Equal(PdfBytes, content);
    }

    [Fact]
    public async Task OtherEmployeesAndCitizensCannotUseTheStaffApi()
    {
        var caseId = factory.Cases.NewCase("citizen-staff-2");
        var document = await UploadAsCitizen(caseId, "citizen-staff-2");

        using var otherClerk = factory.ClientFor("clerk-other-department", "CLERK");
        using var list = await otherClerk.GetAsync(new Uri($"/api/staff/documents?caseId={caseId}", UriKind.Relative));
        Assert.Equal(HttpStatusCode.NotFound, list.StatusCode);
        using var download = await otherClerk.GetAsync(new Uri($"/api/staff/documents/{document.Id}/content", UriKind.Relative));
        Assert.Equal(HttpStatusCode.NotFound, download.StatusCode);

        using var citizen = factory.ClientFor("citizen-staff-2", "CITIZEN");
        using var forbidden = await citizen.GetAsync(new Uri($"/api/staff/documents?caseId={caseId}", UriKind.Relative));
        Assert.Equal(HttpStatusCode.Forbidden, forbidden.StatusCode);
    }
}
