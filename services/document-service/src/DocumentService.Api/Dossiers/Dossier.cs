namespace DocumentService.Api.Dossiers;

public enum DossierStatus { Draft, Published, Closed }

public enum ApplicationStatus { Draft, Submitted }

public enum CheckStatus { Ok, Warning, Error }

/// <summary>
/// A list of documents an organization asks for, e.g. an employer's hiring file (ADR 0018). Editable while
/// a draft; once published its requirements are fixed, because applications refer to them.
/// </summary>
public sealed class Dossier
{
    public Guid Id { get; init; }
    /// <summary>Short public code used in links, e.g. "OC-2026-7K3P".</summary>
    public required string Code { get; init; }
    public required string OwnerId { get; init; }
    public required string Organization { get; set; }
    public required string Title { get; set; }
    public string? Description { get; set; }
    public DateOnly? Deadline { get; set; }
    public DossierStatus Status { get; set; }
    public DateTimeOffset CreatedAt { get; init; }
    public DateTimeOffset? PublishedAt { get; set; }
    public List<DossierRequirement> Requirements { get; set; } = [];

    /// <summary>Open for new applications and uploads.</summary>
    public bool IsOpen(DateOnly today) => Status == DossierStatus.Published && (Deadline is null || Deadline >= today);
}

/// <summary>One document of a dossier and the rules the agent checks it against.</summary>
public sealed class DossierRequirement
{
    public Guid Id { get; init; }
    public Guid DossierId { get; init; }
    public int Position { get; set; }
    /// <summary>The organization's own label, shown to candidates.</summary>
    public required string Name { get; set; }
    /// <summary>What kind of document the agent expects (<see cref="DossierKinds"/>).</summary>
    public required string Kind { get; set; }
    public bool Required { get; set; }
    /// <summary>The document must have been issued within this many months.</summary>
    public int? MaxAgeMonths { get; set; }
    /// <summary>The document must not have expired (identity cards, licences, certificates with a validity).</summary>
    public bool MustBeValid { get; set; }
    public int? MaxPages { get; set; }
    /// <summary>The candidate's name must appear in the document.</summary>
    public bool NameMustMatch { get; set; }
    /// <summary>Free-text guidance for candidates.</summary>
    public string? Instructions { get; set; }
}

/// <summary>A candidate's answer to a dossier: one file per requirement.</summary>
public sealed class DossierApplication
{
    public Guid Id { get; init; }
    public Guid DossierId { get; init; }
    public required string ApplicantId { get; init; }
    public required string ApplicantName { get; set; }
    public ApplicationStatus Status { get; set; }
    public DateTimeOffset CreatedAt { get; init; }
    public DateTimeOffset? SubmittedAt { get; set; }
    public List<DossierFile> Files { get; set; } = [];
}

/// <summary>
/// An uploaded file and the agent's verdict on it. As in the case pre-check (ADR 0013) the extracted text
/// is not stored: only the conclusions.
/// </summary>
public sealed class DossierFile
{
    public Guid Id { get; init; }
    public Guid ApplicationId { get; init; }
    public Guid RequirementId { get; init; }
    public required string FileName { get; init; }
    public required string ContentType { get; init; }
    public long SizeBytes { get; init; }
    public required string Sha256 { get; init; }
    public required string ObjectKey { get; init; }
    public DateTimeOffset UploadedAt { get; init; }
    public CheckStatus CheckStatus { get; set; }
    public string? DetectedKind { get; set; }
    public double? KindConfidence { get; set; }
    public required string Classifier { get; set; }
    public List<DossierFinding> Findings { get; set; } = [];
    public DateTimeOffset CheckedAt { get; set; }
}

/// <summary>
/// One conclusion of the agent, as a stable code the UI translates (never free text), with the facts
/// that explain it: a date found in the document, a limit and the value that exceeded it, the kind of
/// document recognized instead of the one asked for.
/// </summary>
public sealed record DossierFinding(
    string Code, string Severity, DateOnly? Date = null, int? Limit = null, int? Count = null, string? Kind = null);
