using System.Security.Cryptography;
using System.Threading.RateLimiting;
using DocumentService.Api.Auth;
using DocumentService.Api.Cases;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace DocumentService.Api.Documents;

public sealed record DocumentResponse(
    Guid Id,
    Guid CaseId,
    string DocumentType,
    string FileName,
    string ContentType,
    long SizeBytes,
    bool Locked,
    DateTimeOffset UploadedAt)
{
    public static DocumentResponse From(StoredDocument d) =>
        new(d.Id, d.CaseId, d.DocumentType, d.FileName, d.ContentType, d.SizeBytes, d.Locked, d.UploadedAt);
}

public sealed record LockRequest(Guid CaseId);

public static class DocumentEndpoints
{
    /// <summary>Upper bound for any upload; each document type may allow less (maxSizeMb).</summary>
    public const long MaxUploadBytes = 25L * 1024 * 1024;

    /// <summary>
    /// Files a case may take before they are locked (at submission, or when the citizen answers a request for
    /// information). Every file is stored and later read by the pre-check (OCR): without a cap one draft could fill
    /// the storage. Locked files do not count, since they cannot be deleted to make room for the one a clerk asks for.
    /// </summary>
    public const int MaxDocumentsPerCase = 20;

    /// <summary>
    /// Files a case may hold in all, locked ones included: room for the files of a request for information after a
    /// full submission. Locking is the citizen's own call (case-service makes it with their token), so without a
    /// total, locking and uploading again would take any number of files.
    /// </summary>
    public const int MaxDocumentsPerCaseInTotal = 40;

    /// <summary>Uploads per user and minute, case documents and dossier files together.</summary>
    public const string UploadRateLimit = "uploads";

    public const int UploadsPerMinute = 30;

    /// <summary>Case states in which the citizen may add documents.</summary>
    private static readonly HashSet<string> EditableStatuses = ["DRAFT", "NEEDS_INFO"];

    public static void AddUploadRateLimit(this IServiceCollection services) =>
        services.AddRateLimiter(o => o.AddPolicy(UploadRateLimit, http => RateLimitPartition.GetFixedWindowLimiter(
            http.User.Identity?.IsAuthenticated == true ? http.User.UserId() : "anonymous",
            _ => new FixedWindowRateLimiterOptions { PermitLimit = UploadsPerMinute, Window = TimeSpan.FromMinutes(1) })));

    public static void MapDocumentEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/documents").RequireAuthorization(KeycloakRoles.Citizen);

        group.MapPost("/", Upload)
            .RequireRateLimiting(UploadRateLimit)
            .DisableAntiforgery(); // bearer tokens, no cookies: no CSRF risk
        group.MapGet("/", ListForCase);
        group.MapGet("/{id:guid}/content", Download);
        group.MapDelete("/{id:guid}", Delete);
        group.MapPost("/lock", Lock);
    }

    private static async Task<Results<Created<DocumentResponse>, ProblemHttpResult, NotFound>> Upload(
        HttpContext http,
        [FromForm] Guid caseId,
        [FromForm] string documentType,
        IFormFile file,
        ICaseServiceClient cases,
        IDocumentStorage storage,
        DocumentsDbContext db,
        TimeProvider time,
        CancellationToken ct)
    {
        var token = await http.GetTokenAsync("access_token") ?? "";
        var caseInfo = await cases.GetOwnCaseAsync(caseId, token, ct);
        if (caseInfo is null)
        {
            return TypedResults.NotFound();
        }

        if (!EditableStatuses.Contains(caseInfo.Status))
        {
            return Invalid("caseId", "CASE_NOT_EDITABLE");
        }

        var rules = await cases.GetDocumentRulesAsync(caseInfo.RequestTypeCode, ct);
        var rule = rules.FirstOrDefault(r => r.Code == documentType);
        if (rule is null)
        {
            return Invalid("documentType", "UNKNOWN_DOCUMENT_TYPE");
        }

        if (file.Length == 0)
        {
            return Invalid("file", "EMPTY_FILE");
        }

        if (file.Length > rule.MaxSizeMb * 1024L * 1024L)
        {
            return Invalid("file", "FILE_TOO_LARGE");
        }

        var held = db.Documents.Where(d => d.CaseId == caseId);
        if (await held.CountAsync(d => !d.Locked, ct) >= MaxDocumentsPerCase
            || await held.CountAsync(ct) >= MaxDocumentsPerCaseInTotal)
        {
            return Invalid("file", "TOO_MANY_DOCUMENTS");
        }

        await using var buffer = new MemoryStream((int)file.Length);
        await file.CopyToAsync(buffer, ct);
        var detectedType = FileSignature.Detect(buffer.GetBuffer().AsSpan(0, (int)Math.Min(buffer.Length, FileSignature.HeaderLength)));
        if (detectedType is null || !rule.AcceptedTypes.Contains(detectedType))
        {
            return Invalid("file", "UNSUPPORTED_FILE_TYPE");
        }

        buffer.Position = 0;
        var sha256 = Convert.ToHexStringLower(await SHA256.HashDataAsync(buffer, ct));

        var id = Guid.NewGuid();
        var document = new StoredDocument
        {
            Id = id,
            CaseId = caseId,
            OwnerId = http.User.UserId(),
            DocumentType = documentType,
            FileName = SafeFileName(file.FileName, detectedType),
            ContentType = detectedType,
            SizeBytes = buffer.Length,
            Sha256 = sha256,
            ObjectKey = $"cases/{caseId}/{id}",
            UploadedAt = time.GetUtcNow(),
        };

        buffer.Position = 0;
        await storage.PutAsync(document.ObjectKey, buffer, detectedType, ct);
        db.Documents.Add(document);
        await db.SaveChangesAsync(ct);

        return TypedResults.Created($"/api/documents/{id}", DocumentResponse.From(document));
    }

    private static async Task<Ok<List<DocumentResponse>>> ListForCase(
        HttpContext http, [FromQuery] Guid caseId, DocumentsDbContext db, CancellationToken ct)
    {
        var owner = http.User.UserId();
        var documents = await db.Documents
            .Where(d => d.CaseId == caseId && d.OwnerId == owner)
            .OrderBy(d => d.UploadedAt)
            .ToListAsync(ct);
        return TypedResults.Ok(documents.Select(DocumentResponse.From).ToList());
    }

    private static async Task<Results<FileStreamHttpResult, NotFound>> Download(
        HttpContext http, Guid id, DocumentsDbContext db, IDocumentStorage storage, CancellationToken ct)
    {
        var document = await FindOwn(http, id, db, ct);
        if (document is null)
        {
            return TypedResults.NotFound();
        }

        var stream = await storage.GetAsync(document.ObjectKey, ct);
        http.Response.Headers.XContentTypeOptions = "nosniff";
        return TypedResults.File(stream, document.ContentType, document.FileName);
    }

    private static async Task<Results<NoContent, NotFound, ProblemHttpResult>> Delete(
        HttpContext http, Guid id, DocumentsDbContext db, IDocumentStorage storage, CancellationToken ct)
    {
        var document = await FindOwn(http, id, db, ct);
        if (document is null)
        {
            return TypedResults.NotFound();
        }

        if (document.Locked)
        {
            return TypedResults.Problem(
                detail: "Documents of a submitted case cannot be deleted.",
                statusCode: StatusCodes.Status409Conflict,
                extensions: new Dictionary<string, object?> { ["code"] = "DOCUMENT_LOCKED" });
        }

        // One conditional statement: a lock that lands between the read above and here wins.
        var deleted = await db.Documents.Where(d => d.Id == document.Id && !d.Locked).ExecuteDeleteAsync(ct);
        if (deleted == 0)
        {
            return TypedResults.Problem(
                detail: "Documents of a submitted case cannot be deleted.",
                statusCode: StatusCodes.Status409Conflict,
                extensions: new Dictionary<string, object?> { ["code"] = "DOCUMENT_LOCKED" });
        }

        await storage.DeleteAsync(document.ObjectKey, ct);
        return TypedResults.NoContent();
    }

    /// <summary>Called by case-service (with the citizen's token) when the case is submitted. Idempotent.</summary>
    private static async Task<NoContent> Lock(
        HttpContext http, LockRequest request, DocumentsDbContext db, CancellationToken ct)
    {
        var owner = http.User.UserId();
        await db.Documents
            .Where(d => d.CaseId == request.CaseId && d.OwnerId == owner && !d.Locked)
            .ExecuteUpdateAsync(s => s.SetProperty(d => d.Locked, true), ct);
        return TypedResults.NoContent();
    }

    /// <summary>Someone else's document answers 404, so ids cannot be probed.</summary>
    private static Task<StoredDocument?> FindOwn(HttpContext http, Guid id, DocumentsDbContext db, CancellationToken ct)
    {
        var owner = http.User.UserId();
        return db.Documents.FirstOrDefaultAsync(d => d.Id == id && d.OwnerId == owner, ct);
    }

    /// <summary>Same shape as case-service errors (422 + [{field, code}]), so the UI handles both alike.</summary>
    private static ProblemHttpResult Invalid(string field, string code) =>
        TypedResults.Problem(
            detail: "Validation failed",
            statusCode: StatusCodes.Status422UnprocessableEntity,
            extensions: new Dictionary<string, object?>
            {
                ["code"] = "VALIDATION_FAILED",
                ["errors"] = new[] { new { field, code } },
            });

    /// <summary>Keeps only a safe base name: no paths, no control characters, the right extension.</summary>
    internal static string SafeFileName(string? original, string contentType)
    {
        // Browsers may send a Windows path ("C:\fakepath\x.pdf"): split on both separators, because on
        // Linux Path.GetFileName treats '\' as an ordinary character.
        var baseName = (original ?? "").Split('/', '\\')[^1];
        var name = Path.GetFileNameWithoutExtension(baseName);
        var cleaned = new string(name.Where(c => char.IsLetterOrDigit(c) || c is '-' or '_' or ' ' or '.').ToArray()).Trim();
        if (cleaned.Length == 0)
        {
            cleaned = "document";
        }

        if (cleaned.Length > 100)
        {
            cleaned = cleaned[..100];
        }

        var extension = contentType switch
        {
            "application/pdf" => ".pdf",
            "image/jpeg" => ".jpg",
            "image/png" => ".png",
            _ => "",
        };
        return cleaned + extension;
    }
}
