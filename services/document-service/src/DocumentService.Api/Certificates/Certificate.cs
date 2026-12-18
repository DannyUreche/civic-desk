namespace DocumentService.Api.Certificates;

/// <summary>
/// A certificate issued for an approved case (ADR 0014). The PDF is in object storage; its SHA-256 is kept
/// here so anyone can check that a file is exactly the one issued.
/// </summary>
public sealed class Certificate
{
    public Guid Id { get; init; }
    public Guid CaseId { get; init; }
    public required string CertificateNumber { get; init; }
    /// <summary>Random, unguessable; printed with the QR code and used by the public verification page.</summary>
    public required string VerificationCode { get; init; }
    public required string RegistrationNumber { get; init; }
    public required string RequestTypeCode { get; init; }
    public required string RequestTypeNameRo { get; init; }
    public required string RequestTypeNameEn { get; init; }
    public required string HolderId { get; init; }
    public required string HolderName { get; init; }
    public DateTimeOffset IssuedAt { get; init; }
    public required string Sha256 { get; init; }
    public long SizeBytes { get; init; }
    public required string ObjectKey { get; init; }
    /// <summary>Who signed the PDF (ADR 0030); null for certificates issued before signing existed.</summary>
    public string? SignerSubject { get; init; }
    /// <summary>SHA-256 of the signing certificate, so a reader can compare it with the one in the PDF.</summary>
    public string? SignerFingerprint { get; init; }
}
