using System.Collections.Concurrent;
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

    public Task<CaseInfo?> GetOwnCaseAsync(Guid caseId, string accessToken, CancellationToken ct) =>
        Task.FromResult(_cases.TryGetValue(caseId, out var c) && c.Owner == accessToken
            ? new CaseInfo(caseId, c.Status, "TEST_TYPE")
            : null);

    public Task<IReadOnlyList<RequiredDocumentRule>> GetDocumentRulesAsync(string requestTypeCode, CancellationToken ct) =>
        Task.FromResult(Rules);
}
