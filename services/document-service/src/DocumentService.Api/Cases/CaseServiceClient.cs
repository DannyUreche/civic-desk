using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;

namespace DocumentService.Api.Cases;

/// <summary>The parts of a case that document-service needs to authorize an upload.</summary>
public sealed record CaseInfo(Guid Id, string Status, string RequestTypeCode);

public sealed record LocalizedText(string Ro, string En);

/// <summary>Upload rules of one document type, defined as data in case-service (ADR 0004).</summary>
public sealed record RequiredDocumentRule(
    string Code,
    LocalizedText Label,
    bool Required,
    IReadOnlyList<string> AcceptedTypes,
    int MaxSizeMb);

public interface ICaseServiceClient
{
    /// <summary>Returns the case if the token's user owns it, otherwise null.</summary>
    Task<CaseInfo?> GetOwnCaseAsync(Guid caseId, string accessToken, CancellationToken ct);

    Task<IReadOnlyList<RequiredDocumentRule>> GetDocumentRulesAsync(string requestTypeCode, CancellationToken ct);

    /// <summary>
    /// True if the token's employee may work on the case. case-service decides (department rules),
    /// so document-service never duplicates them.
    /// </summary>
    Task<bool> CanStaffReadCaseAsync(Guid caseId, string accessToken, CancellationToken ct);
}

/// <summary>
/// Calls case-service with the citizen's own token, so case-service applies its own ownership rules:
/// a citizen cannot attach files to somebody else's case.
/// </summary>
public sealed class HttpCaseServiceClient(HttpClient http) : ICaseServiceClient
{
    public async Task<CaseInfo?> GetOwnCaseAsync(Guid caseId, string accessToken, CancellationToken ct)
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, new Uri($"/api/cases/{caseId}", UriKind.Relative));
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);
        using var response = await http.SendAsync(request, ct);
        if (response.StatusCode is HttpStatusCode.NotFound or HttpStatusCode.Forbidden)
        {
            return null;
        }

        response.EnsureSuccessStatusCode();
        return await response.Content.ReadFromJsonAsync<CaseInfo>(ct);
    }

    public async Task<IReadOnlyList<RequiredDocumentRule>> GetDocumentRulesAsync(string requestTypeCode, CancellationToken ct)
    {
        var type = await http.GetFromJsonAsync<RequestTypeDocuments>(
            new Uri($"/api/public/request-types/{Uri.EscapeDataString(requestTypeCode)}", UriKind.Relative), ct);
        return type?.RequiredDocuments ?? [];
    }

    public async Task<bool> CanStaffReadCaseAsync(Guid caseId, string accessToken, CancellationToken ct)
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, new Uri($"/api/back-office/cases/{caseId}", UriKind.Relative));
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);
        using var response = await http.SendAsync(request, ct);
        if (response.StatusCode is HttpStatusCode.NotFound or HttpStatusCode.Forbidden)
        {
            return false;
        }

        response.EnsureSuccessStatusCode();
        return true;
    }

    private sealed record RequestTypeDocuments(IReadOnlyList<RequiredDocumentRule> RequiredDocuments);
}
