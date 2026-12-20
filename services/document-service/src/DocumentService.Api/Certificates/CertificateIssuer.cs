using System.Security.Cryptography;
using DocumentService.Api.Configuration;
using DocumentService.Api.Documents;
using DocumentService.Api.Messaging;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using Npgsql;

namespace DocumentService.Api.Certificates;

/// <summary>
/// Issues the certificate of an approved case once (unique case id): renders and signs the PDF, stores it in
/// object storage, then records its fingerprint. A redelivered case.approved finds it and does nothing.
/// </summary>
public sealed class CertificateIssuer(
    DocumentsDbContext db, IDocumentStorage storage, CertificateSigner signer, IOptions<CertificateOptions> options,
    TimeProvider time, ILogger<CertificateIssuer> log)
{
    /// <summary>No 0/O, 1/I/L: easy to type from paper.</summary>
    private const string Alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

    public async Task<Certificate?> IssueAsync(CaseEventPayload approved, CancellationToken ct)
    {
        if (await db.Certificates.AnyAsync(c => c.CaseId == approved.CaseId, ct))
        {
            return null;
        }

        var settings = options.Value;
        var issuedAt = approved.OccurredAt == default ? time.GetUtcNow() : approved.OccurredAt;
        var code = RandomNumberGenerator.GetString(Alphabet, 12);
        var registration = approved.RegistrationNumber ?? throw new InvalidOperationException("Approved case without number");
        var content = new CertificateContent(
            settings.IssuerName,
            CertificateNumber: registration.Replace("CD-", "CERT-", StringComparison.Ordinal),
            registration,
            approved.RequestTypeName?.Ro ?? approved.RequestTypeCode ?? "",
            approved.RequestTypeName?.En ?? approved.RequestTypeCode ?? "",
            approved.Applicant?.Name ?? "",
            issuedAt,
            code,
            $"{settings.WebAppUrl.TrimEnd('/')}/verify/{code}");

        var pdf = signer.Sign(CertificatePdf.Render(content), $"Certificate {content.CertificateNumber}");
        // Its own key: a parallel delivery of the same event must not overwrite (or later delete) this PDF.
        var id = Guid.NewGuid();
        var key = $"certificates/{approved.CaseId}/{id}.pdf";
        using (var stream = new MemoryStream(pdf))
        {
            await storage.PutAsync(key, stream, "application/pdf", ct);
        }

        var certificate = new Certificate
        {
            Id = id,
            CaseId = approved.CaseId,
            CertificateNumber = content.CertificateNumber,
            VerificationCode = code,
            RegistrationNumber = registration,
            RequestTypeCode = approved.RequestTypeCode ?? "",
            RequestTypeNameRo = content.RequestTypeNameRo,
            RequestTypeNameEn = content.RequestTypeNameEn,
            HolderId = approved.Applicant?.Id ?? "",
            HolderName = content.HolderName,
            IssuedAt = issuedAt,
            Sha256 = Convert.ToHexStringLower(SHA256.HashData(pdf)),
            SizeBytes = pdf.Length,
            ObjectKey = key,
            SignerSubject = signer.Signer.Subject,
            SignerFingerprint = signer.Signer.Fingerprint,
        };
        db.Certificates.Add(certificate);
        try
        {
            await db.SaveChangesAsync(ct);
            return certificate;
        }
        catch (DbUpdateException ex) when (ex.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation })
        {
            // A parallel delivery issued it first: its PDF, under its own key, is the one recorded; this one goes.
            await storage.DeleteAsync(key, ct);
            return null;
        }
        catch
        {
            // Not recorded (a database failure, or shutdown): the PDF would stay in storage with the holder's name and
            // nothing pointing to it. The event is tried again and issues a new one.
            await RemoveAsync(key);
            throw;
        }
    }

    private async Task RemoveAsync(string key)
    {
        try
        {
            await storage.DeleteAsync(key, CancellationToken.None);
        }
        catch (Exception ex)
        {
            // The original failure matters more; this one is only logged.
            log.CertificatePdfNotRemoved(ex, key);
        }
    }
}
