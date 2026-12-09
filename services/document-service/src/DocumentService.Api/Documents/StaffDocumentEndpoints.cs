using DocumentService.Api.Auth;
using DocumentService.Api.Cases;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace DocumentService.Api.Documents;

/// <summary>
/// Read-only access for clerks and heads of department. Whether an employee may see a case is decided
/// by case-service (department of the case vs. the token's departments), asked with the employee's token.
/// </summary>
public static class StaffDocumentEndpoints
{
    public static void MapStaffDocumentEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/staff/documents").RequireAuthorization(KeycloakRoles.Staff);
        group.MapGet("/", ListForCase);
        group.MapGet("/{id:guid}/content", Download);
    }

    private static async Task<Results<Ok<List<DocumentResponse>>, NotFound>> ListForCase(
        HttpContext http, [FromQuery] Guid caseId, ICaseServiceClient cases, DocumentsDbContext db, CancellationToken ct)
    {
        if (!await cases.CanStaffReadCaseAsync(caseId, await Token(http), ct))
        {
            return TypedResults.NotFound();
        }

        var documents = await db.Documents
            .Where(d => d.CaseId == caseId)
            .OrderBy(d => d.UploadedAt)
            .ToListAsync(ct);
        return TypedResults.Ok(documents.Select(DocumentResponse.From).ToList());
    }

    private static async Task<Results<FileStreamHttpResult, NotFound>> Download(
        HttpContext http, Guid id, ICaseServiceClient cases, DocumentsDbContext db, IDocumentStorage storage,
        CancellationToken ct)
    {
        var document = await db.Documents.FirstOrDefaultAsync(d => d.Id == id, ct);
        if (document is null || !await cases.CanStaffReadCaseAsync(document.CaseId, await Token(http), ct))
        {
            return TypedResults.NotFound();
        }

        var stream = await storage.GetAsync(document.ObjectKey, ct);
        http.Response.Headers.XContentTypeOptions = "nosniff";
        return TypedResults.File(stream, document.ContentType, document.FileName);
    }

    private static async Task<string> Token(HttpContext http) => await http.GetTokenAsync("access_token") ?? "";
}
