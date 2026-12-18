using System.Threading.RateLimiting;
using DocumentService.Api.Auth;
using DocumentService.Api.Cases;
using DocumentService.Api.Documents;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.EntityFrameworkCore;

namespace DocumentService.Api.Certificates;

public sealed record CertificateResponse(
    Guid Id, string CertificateNumber, string RegistrationNumber, DateTimeOffset IssuedAt, string Sha256, string VerificationCode);

/// <summary>What anyone holding the code may see: enough to trust the paper, not the holder's identity.</summary>
public sealed record CertificateVerification(
    string CertificateNumber,
    string RegistrationNumber,
    string RequestTypeNameRo,
    string RequestTypeNameEn,
    string HolderInitials,
    DateTimeOffset IssuedAt,
    string Sha256,
    string? SignerSubject = null,
    string? SignerFingerprint = null);

public static class CertificateEndpoints
{
    public const string PublicRateLimit = "public-verification";

    public static void AddCertificateRateLimits(this IServiceCollection services) =>
        services.AddRateLimiter(o =>
        {
            o.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
            o.AddPolicy(PublicRateLimit, http => RateLimitPartition.GetFixedWindowLimiter(
                http.Connection.RemoteIpAddress?.ToString() ?? "unknown",
                _ => new FixedWindowRateLimiterOptions { PermitLimit = 30, Window = TimeSpan.FromMinutes(1) }));
        });

    public static void MapCertificateEndpoints(this IEndpointRouteBuilder app)
    {
        var citizen = app.MapGroup("/api/certificates").RequireAuthorization(KeycloakRoles.Citizen);
        citizen.MapGet("/", GetForCase);
        citizen.MapGet("/{id:guid}/content", Download);

        app.MapGet("/api/public/certificates/signing-certificate", SigningCertificate).AllowAnonymous();
        app.MapGet("/api/public/certificates/{code}", Verify).AllowAnonymous().RequireRateLimiting(PublicRateLimit);
    }

    /// <summary>The certificate of the citizen's own case; 404 while it is being issued or for someone else's case.</summary>
    private static async Task<Results<Ok<CertificateResponse>, NotFound>> GetForCase(
        HttpContext http, Guid caseId, ICaseServiceClient cases, DocumentsDbContext db, CancellationToken ct)
    {
        if (await cases.GetOwnCaseAsync(caseId, await http.GetTokenAsync("access_token") ?? "", ct) is null)
        {
            return TypedResults.NotFound();
        }

        var c = await db.Certificates.FirstOrDefaultAsync(x => x.CaseId == caseId, ct);
        return c is null
            ? TypedResults.NotFound()
            : TypedResults.Ok(new CertificateResponse(c.Id, c.CertificateNumber, c.RegistrationNumber, c.IssuedAt, c.Sha256,
                c.VerificationCode));
    }

    private static async Task<Results<FileStreamHttpResult, NotFound>> Download(
        HttpContext http, Guid id, ICaseServiceClient cases, DocumentsDbContext db, IDocumentStorage storage, CancellationToken ct)
    {
        var c = await db.Certificates.FirstOrDefaultAsync(x => x.Id == id, ct);
        if (c is null || await cases.GetOwnCaseAsync(c.CaseId, await http.GetTokenAsync("access_token") ?? "", ct) is null)
        {
            return TypedResults.NotFound();
        }

        http.Response.Headers.XContentTypeOptions = "nosniff";
        return TypedResults.File(await storage.GetAsync(c.ObjectKey, ct), "application/pdf", $"{c.CertificateNumber}.pdf");
    }

    private static async Task<Results<Ok<CertificateVerification>, NotFound>> Verify(
        string code, DocumentsDbContext db, CancellationToken ct)
    {
        var normalized = code.Trim().ToUpperInvariant();
        var c = await db.Certificates.FirstOrDefaultAsync(x => x.VerificationCode == normalized, ct);
        return c is null
            ? TypedResults.NotFound()
            : TypedResults.Ok(new CertificateVerification(c.CertificateNumber, c.RegistrationNumber, c.RequestTypeNameRo,
                c.RequestTypeNameEn, Initials(c.HolderName), c.IssuedAt, c.Sha256, c.SignerSubject, c.SignerFingerprint));
    }

    /// <summary>The current signing certificate (ADR 0030), in PEM, to check signatures outside CivicDesk.</summary>
    private static FileContentHttpResult SigningCertificate(CertificateSigner signer, HttpContext http)
    {
        http.Response.Headers.XContentTypeOptions = "nosniff";
        return TypedResults.File(System.Text.Encoding.ASCII.GetBytes(signer.CertificatePem), "application/x-pem-file",
            "civicdesk-signing-certificate.pem");
    }

    /// <summary>"Ion Popescu" → "I. P.": confirms the person to whoever holds the paper, reveals little to a guesser.</summary>
    internal static string Initials(string name) => string.Join(' ',
        name.Split(' ', StringSplitOptions.RemoveEmptyEntries).Select(part => char.ToUpperInvariant(part[0]) + "."));
}
