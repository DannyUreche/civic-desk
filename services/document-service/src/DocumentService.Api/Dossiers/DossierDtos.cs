namespace DocumentService.Api.Dossiers;

public sealed record RequirementInput(
    string? Name,
    string? Kind,
    bool Required,
    int? MaxAgeMonths,
    bool MustBeValid,
    int? MaxPages,
    bool NameMustMatch,
    string? Instructions);

public sealed record DossierInput(
    string? Organization, string? Title, string? Description, DateOnly? Deadline, List<RequirementInput>? Requirements);

public sealed record ApplyRequest(string? Code);

public sealed record RequirementResponse(
    Guid Id,
    int Position,
    string Name,
    string Kind,
    bool Required,
    int? MaxAgeMonths,
    bool MustBeValid,
    int? MaxPages,
    bool NameMustMatch,
    string? Instructions)
{
    public static RequirementResponse From(DossierRequirement r) =>
        new(r.Id, r.Position, r.Name, r.Kind, r.Required, r.MaxAgeMonths, r.MustBeValid, r.MaxPages, r.NameMustMatch, r.Instructions);
}

/// <summary>What anyone may see of a published dossier.</summary>
public sealed record PublicDossierResponse(
    string Code,
    string Organization,
    string Title,
    string? Description,
    DateOnly? Deadline,
    bool Open,
    IReadOnlyList<RequirementResponse> Requirements);

public sealed record EmployerDossierResponse(
    Guid Id,
    string Code,
    string Organization,
    string Title,
    string? Description,
    DateOnly? Deadline,
    string Status,
    DateTimeOffset CreatedAt,
    DateTimeOffset? PublishedAt,
    IReadOnlyList<RequirementResponse> Requirements,
    int SubmittedCount,
    int InProgressCount);

public sealed record DossierHeader(string Code, string Organization, string Title, DateOnly? Deadline, bool Open);

public sealed record ApplicationFileResponse(
    Guid Id,
    string FileName,
    string ContentType,
    long SizeBytes,
    DateTimeOffset UploadedAt,
    string CheckStatus,
    string? DetectedKind,
    string Classifier,
    IReadOnlyList<DossierFinding> Findings);

/// <summary>State: OK, WARNING, ERROR (a file and the agent's verdict), MISSING (required, no file), EMPTY (optional).</summary>
public sealed record ApplicationItem(RequirementResponse Requirement, ApplicationFileResponse? File, string State);

/// <param name="Percent">Required documents present and without errors, out of all required documents.</param>
public sealed record ApplicationSummary(
    int RequiredCount, int OkCount, int WarningCount, int ErrorCount, int MissingCount, int Percent, bool CanSubmit);

public sealed record ApplicationResponse(
    Guid Id,
    string Status,
    string ApplicantName,
    DateTimeOffset CreatedAt,
    DateTimeOffset? SubmittedAt,
    DossierHeader Dossier,
    IReadOnlyList<ApplicationItem> Items,
    ApplicationSummary Summary);

public sealed record ApplicationListItem(
    Guid Id, string Status, string ApplicantName, DateTimeOffset? SubmittedAt, DossierHeader Dossier, ApplicationSummary Summary);
