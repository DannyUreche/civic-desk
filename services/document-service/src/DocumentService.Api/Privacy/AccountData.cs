using DocumentService.Api.Auth;
using DocumentService.Api.Configuration;
using DocumentService.Api.Documents;
using DocumentService.Api.Dossiers;
using DocumentService.Api.Messaging;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace DocumentService.Api.Privacy;

/// <summary>A job application in the citizen's data export, with the agent's verdict on each file.</summary>
public sealed record ExportedApplication(
    Guid Id,
    string DossierCode,
    string Organization,
    string Title,
    string Status,
    DateTimeOffset CreatedAt,
    DateTimeOffset? SubmittedAt,
    IReadOnlyList<ExportedFile> Files);

public sealed record ExportedFile(
    string Requirement,
    string FileName,
    string ContentType,
    long SizeBytes,
    string Sha256,
    DateTimeOffset UploadedAt,
    string CheckStatus,
    IReadOnlyList<DossierFinding> Findings);

public sealed record DocumentExport(IReadOnlyList<DocumentResponse> Documents, IReadOnlyList<ExportedApplication> JobApplications);

/// <summary>The citizen's data held by document-service: a copy, and erasure on <c>account.erased</c> (ADR 0023).</summary>
public static class AccountDataEndpoints
{
    public static void MapAccountDataEndpoints(this IEndpointRouteBuilder app) =>
        app.MapGet("/api/me/export", Export).RequireAuthorization();

    private static async Task<DocumentExport> Export(HttpContext http, DocumentsDbContext db, CancellationToken ct)
    {
        var me = http.User.UserId();
        var documents = await db.Documents.AsNoTracking()
            .Where(d => d.OwnerId == me)
            .OrderBy(d => d.UploadedAt)
            .ToListAsync(ct);
        var applications = await db.Applications.AsNoTracking()
            .Where(a => a.ApplicantId == me)
            .Include(a => a.Files)
            .OrderBy(a => a.CreatedAt)
            .ToListAsync(ct);
        var dossierIds = applications.Select(a => a.DossierId).Distinct().ToList();
        var dossiers = await db.Dossiers.AsNoTracking()
            .Where(d => dossierIds.Contains(d.Id))
            .Include(d => d.Requirements)
            .ToDictionaryAsync(d => d.Id, ct);

        return new DocumentExport(
            documents.Select(DocumentResponse.From).ToList(),
            applications.Select(a =>
            {
                var dossier = dossiers[a.DossierId];
                return new ExportedApplication(a.Id, dossier.Code, dossier.Organization, dossier.Title, a.Status.ToString(),
                    a.CreatedAt, a.SubmittedAt,
                    a.Files.Select(f => new ExportedFile(
                        dossier.Requirements.FirstOrDefault(r => r.Id == f.RequirementId)?.Name ?? "",
                        f.FileName, f.ContentType, f.SizeBytes, f.Sha256, f.UploadedAt, f.CheckStatus.ToString(),
                        f.Findings)).ToList());
            }).ToList());
    }
}

/// <summary>
/// Deletes what document-service holds about a citizen who erased their account: the documents of their drafts
/// (unlocked) and their job applications. Documents of submitted requests are locked: they belong to the public
/// record and stay, like the request itself. Running it twice deletes nothing more, so redelivery is harmless.
/// </summary>
public sealed class AccountEraser(DocumentsDbContext db, IDocumentStorage storage, ILogger<AccountEraser> log)
{
    public async Task EraseAsync(string userId, CancellationToken ct)
    {
        var documents = await db.Documents.Where(d => d.OwnerId == userId && !d.Locked).ToListAsync(ct);
        var documentIds = documents.Select(d => d.Id).ToList();
        db.Analyses.RemoveRange(db.Analyses.Where(a => documentIds.Contains(a.DocumentId)));
        db.Documents.RemoveRange(documents);

        var applications = await db.Applications.Where(a => a.ApplicantId == userId).Include(a => a.Files).ToListAsync(ct);
        var files = applications.SelectMany(a => a.Files).ToList();
        db.Files.RemoveRange(files);
        db.Applications.RemoveRange(applications);
        await db.SaveChangesAsync(ct);

        // Rows first: a crash in between leaves orphan objects, never rows that point to nothing.
        foreach (var key in documents.Select(d => d.ObjectKey).Concat(files.Select(f => f.ObjectKey)))
        {
            await storage.DeleteAsync(key, ct);
        }

        log.AccountErased(documents.Count, applications.Count);
    }
}

/// <summary>account.erased: the citizen deleted their account in case-service (ADR 0023).</summary>
public sealed class AccountErasedConsumer(
    IOptions<RabbitOptions> options, IServiceScopeFactory scopes, ILogger<AccountErasedConsumer> log)
    : CaseEventConsumer(options, scopes, log)
{
    protected override string RoutingKey => "account.erased";

    protected override string QueueSuffix => "account-erased";

    protected override async Task HandleAsync(CaseEventPayload payload, IServiceProvider services, CancellationToken ct)
    {
        if (string.IsNullOrEmpty(payload.UserId))
        {
            throw new InvalidOperationException("account.erased without a userId");
        }

        await services.GetRequiredService<AccountEraser>().EraseAsync(payload.UserId, ct);
    }
}
