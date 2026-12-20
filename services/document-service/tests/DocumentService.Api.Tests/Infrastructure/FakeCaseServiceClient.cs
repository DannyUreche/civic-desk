using System.Collections.Concurrent;
using System.Text.Json;
using DocumentService.Api.Cases;

namespace DocumentService.Api.Tests.Infrastructure;

/// <summary>
/// In-memory stand-in for case-service. The real one checks ownership using the forwarded token;
/// here the "token" is the user id (see TestAuthHandler), compared with the registered owner.
/// </summary>
public sealed class FakeCaseServiceClient : ICaseServiceClient
{
    private static readonly LocalizedText Label = new("Document", "Document");

    private readonly ConcurrentDictionary<Guid, (string Owner, string Status)> _cases = new();
    private readonly ConcurrentDictionary<(Guid CaseId, string Employee), bool> _staffAccess = new();
    private readonly ConcurrentDictionary<Guid, Dictionary<string, JsonElement>> _forms = new();

    /// <summary>Form data the back office sees for a case (used by the pre-check report).</summary>
    public void SetForm(Guid caseId, object form) =>
        _forms[caseId] = JsonSerializer.Deserialize<Dictionary<string, JsonElement>>(JsonSerializer.Serialize(form))!;

    /// <summary>Lets an employee see a case, as if it belonged to their department.</summary>
    public void GrantStaffAccess(Guid caseId, string employee) => _staffAccess[(caseId, employee)] = true;

    /// <summary>Document rules of the fake "TEST_TYPE" request type.</summary>
    public static readonly IReadOnlyList<RequiredDocumentRule> Rules =
    [
        new("ID_CARD", Label, true, ["application/pdf", "image/jpeg", "image/png"], 1),
        new("PHOTO", Label, false, ["image/jpeg", "image/png"], 1),
    ];

    public Guid NewCase(string owner, string status = "DRAFT")
    {
        var id = Guid.NewGuid();
        _cases[id] = (owner, status);
        return id;
    }

    /// <summary>Moves a case on, as the workflow would (submitted, information requested...).</summary>
    public void SetStatus(Guid caseId, string status) => _cases[caseId] = (_cases[caseId].Owner, status);

    public Task<CaseInfo?> GetOwnCaseAsync(Guid caseId, string accessToken, CancellationToken ct) =>
        Task.FromResult(_cases.TryGetValue(caseId, out var c) && c.Owner == accessToken
            ? new CaseInfo(caseId, c.Status, "TEST_TYPE")
            : null);

    public Task<IReadOnlyList<RequiredDocumentRule>> GetDocumentRulesAsync(string requestTypeCode, CancellationToken ct) =>
        Task.FromResult(Rules);

    /// <summary>The public catalog; tests replace it to describe their services.</summary>
    public IReadOnlyList<CatalogService> Catalog { get; set; } = [];

    public Task<IReadOnlyList<CatalogService>> GetCatalogAsync(CancellationToken ct) => Task.FromResult(Catalog);

    public Task<bool> CanStaffReadCaseAsync(Guid caseId, string accessToken, CancellationToken ct) =>
        Task.FromResult(_staffAccess.ContainsKey((caseId, accessToken)));

    public Task<StaffCase?> GetStaffCaseAsync(Guid caseId, string accessToken, CancellationToken ct) =>
        Task.FromResult(_staffAccess.ContainsKey((caseId, accessToken))
            ? new StaffCase(caseId, _forms.GetValueOrDefault(caseId), new DateTimeOffset(2026, 12, 1, 10, 0, 0, TimeSpan.Zero), "TEST_TYPE")
            : null);
}
