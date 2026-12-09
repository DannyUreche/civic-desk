namespace DocumentService.Api.Documents;

/// <summary>
/// Metadata of an uploaded file. The bytes live in S3/MinIO under <see cref="ObjectKey"/>;
/// the database only stores what is needed to find, authorize and verify them.
/// </summary>
public sealed class StoredDocument
{
    public Guid Id { get; init; }
    public Guid CaseId { get; init; }
    public required string OwnerId { get; init; }
    public required string DocumentType { get; init; }
    public required string FileName { get; init; }
    public required string ContentType { get; init; }
    public long SizeBytes { get; init; }

    /// <summary>SHA-256 of the content, hex. Lets us prove later that a file was not altered.</summary>
    public required string Sha256 { get; init; }

    public required string ObjectKey { get; init; }

    /// <summary>Set when the case is submitted: the citizen can no longer delete the file.</summary>
    public bool Locked { get; set; }

    public DateTimeOffset UploadedAt { get; init; }
}
