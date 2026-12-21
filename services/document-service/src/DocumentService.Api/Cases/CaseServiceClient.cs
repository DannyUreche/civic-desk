using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Extensions.Caching.Memory;

namespace DocumentService.Api.Cases;

/// <summary>The parts of a case that document-service needs to authorize an upload.</summary>
public sealed record CaseInfo(Guid Id, string Status, string RequestTypeCode);

public sealed record LocalizedText(string Ro, string En);

/// <summary>What an employee sees of a case and the pre-check needs: the form and when it was submitted.</summary>
public sealed record StaffCase(
    Guid Id, Dictionary<string, JsonElement>? FormData, DateTimeOffset? SubmittedAt, string? RequestTypeCode = null);

/// <summary>Upload rules of one document type, defined as data in case-service (ADR 0004).</summary>
public sealed record RequiredDocumentRule(
    string Code,
    LocalizedText Label,
    bool Required,
    IReadOnlyList<string> AcceptedTypes,
    int MaxSizeMb);

/// <summary>A public service of the catalog (ADR 0004), with what the citizen needs to know before applying.</summary>
public sealed record CatalogService(
    string Code,
    LocalizedText Name,
    LocalizedText? Description,
    string Department,
    int SlaDays,
    decimal Fee,
    bool RequiresApproval,
    IReadOnlyList<RequiredDocumentRule> RequiredDocuments);

public interface ICaseServiceClient
{
    /// <summary>Returns the case if the token's user owns it, otherwise null.</summary>
    Task<CaseInfo?> GetOwnCaseAsync(Guid caseId, string accessToken, CancellationToken ct);

    Task<IReadOnlyList<RequiredDocumentRule>> GetDocumentRulesAsync(string requestTypeCode, CancellationToken ct);

    /// <summary>The active public services, as anonymous visitors see them.</summary>
    Task<IReadOnlyList<CatalogService>> GetCatalogAsync(CancellationToken ct);

    /// <summary>
    /// True if the token's employee may work on the case. case-service decides (department rules),
    /// so document-service never duplicates them.
    /// </summary>
    Task<bool> CanStaffReadCaseAsync(Guid caseId, string accessToken, CancellationToken ct);

    /// <summary>The case as the token's employee sees it, or null when they may not work on it.</summary>
    Task<StaffCase?> GetStaffCaseAsync(Guid caseId, string accessToken, CancellationToken ct);
}

/// <summary>
/// Calls case-service with the citizen's own token, so case-service applies its own ownership rules:
/// a citizen cannot attach files to somebody else's case.
/// </summary>
public sealed class HttpCaseServiceClient(HttpClient http, IMemoryCache? cache = null) : ICaseServiceClient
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

    /// <summary>Rules change only when an administrator edits the service: kept a minute, not asked on every upload.</summary>
    public async Task<IReadOnlyList<RequiredDocumentRule>> GetDocumentRulesAsync(string requestTypeCode, CancellationToken ct)
    {
        if (cache is null)
        {
            return await FetchDocumentRulesAsync(requestTypeCode, ct);
        }

        return await cache.GetOrCreateAsync(("document-rules", requestTypeCode), entry =>
        {
            entry.AbsoluteExpirationRelativeToNow = TimeSpan.FromMinutes(1);
            return FetchDocumentRulesAsync(requestTypeCode, ct);
        }) ?? [];
    }

    private async Task<IReadOnlyList<RequiredDocumentRule>> FetchDocumentRulesAsync(string requestTypeCode, CancellationToken ct)
    {
        var type = await http.GetFromJsonAsync<RequestTypeDocuments>(
            new Uri($"/api/public/request-types/{Uri.EscapeDataString(requestTypeCode)}", UriKind.Relative), ct);
        return type?.RequiredDocuments ?? [];
    }

    public async Task<IReadOnlyList<CatalogService>> GetCatalogAsync(CancellationToken ct) =>
        await http.GetFromJsonAsync<List<CatalogService>>(new Uri("/api/public/request-types", UriKind.Relative), ct) ?? [];

    public async Task<bool> CanStaffReadCaseAsync(Guid caseId, string accessToken, CancellationToken ct) =>
        await GetStaffCaseAsync(caseId, accessToken, ct) is not null;

    public async Task<StaffCase?> GetStaffCaseAsync(Guid caseId, string accessToken, CancellationToken ct)
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, new Uri($"/api/back-office/cases/{caseId}", UriKind.Relative));
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);
        using var response = await http.SendAsync(request, ct);
        if (response.StatusCode is HttpStatusCode.NotFound or HttpStatusCode.Forbidden)
        {
            return null;
        }

        response.EnsureSuccessStatusCode();
        return await response.Content.ReadFromJsonAsync<StaffCase>(ct);
    }

    private sealed record RequestTypeDocuments(IReadOnlyList<RequiredDocumentRule> RequiredDocuments);
}
