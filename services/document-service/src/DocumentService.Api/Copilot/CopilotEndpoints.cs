using System.Text.Json;
using DocumentService.Api.Auth;
using DocumentService.Api.Cases;
using DocumentService.Api.Configuration;
using DocumentService.Api.Documents;
using DocumentService.Api.PreCheck;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace DocumentService.Api.Copilot;

/// <summary>
/// <c>GET /api/staff/copilot?caseId=&amp;language=</c> (ADR 0028): what the clerk should check on a case, found by rules
/// (missing required documents, pre-check warnings), plus a summary and a draft request for information written by
/// Claude when a key is configured. Access is the clerk's own: case-service answers 404 for other departments.
/// </summary>
public static class CopilotEndpoints
{
    public const string MissingDocument = "MISSING_DOCUMENT";
    public const string PreCheckPending = "PRECHECK_PENDING";

    public static void MapCopilotEndpoints(this IEndpointRouteBuilder app) =>
        app.MapGet("/api/staff/copilot", Get).RequireAuthorization(KeycloakRoles.Staff);

    private static async Task<Results<Ok<CopilotResponse>, NotFound>> Get(
        HttpContext http,
        [FromQuery] Guid caseId,
        [FromQuery] string? language,
        ICaseServiceClient cases,
        DocumentsDbContext db,
        ICopilotWriter writer,
        IOptions<PreCheckOptions> options,
        TimeProvider time,
        CancellationToken ct)
    {
        var token = await http.GetTokenAsync("access_token") ?? "";
        if (await cases.GetStaffCaseAsync(caseId, token, ct) is not { } staffCase)
        {
            return TypedResults.NotFound();
        }

        var report = await PreCheckEndpoints.BuildReportAsync(staffCase, db, options.Value, time, ct);
        var rules = staffCase.RequestTypeCode is { } code ? await cases.GetDocumentRulesAsync(code, ct) : [];
        var points = Points(report, rules);

        var lang = language == "en" ? "en" : "ro";
        var catalog = await cases.GetCatalogAsync(ct);
        var type = catalog.FirstOrDefault(s => s.Code == staffCase.RequestTypeCode);
        var input = new CopilotInput(
            type is null ? staffCase.RequestTypeCode ?? "" : lang == "en" ? type.Name.En : type.Name.Ro,
            RedactedForm(staffCase.FormData),
            points,
            rules.ToDictionary(r => r.Code, r => lang == "en" ? r.Label.En : r.Label.Ro));
        var text = await writer.WriteAsync(input, lang, ct);
        return TypedResults.Ok(text is { } t
            ? new CopilotResponse(t.Summary, t.Draft.Length == 0 ? null : t.Draft, points, CopilotResponse.ModelSource)
            : new CopilotResponse(null, null, points, CopilotResponse.RulesSource));
    }

    /// <summary>Missing required documents first, then every pre-check warning, in document order.</summary>
    internal static List<CopilotPoint> Points(PreCheckReport report, IReadOnlyList<RequiredDocumentRule> rules)
    {
        var uploaded = report.Documents.Select(d => d.DeclaredType).ToHashSet(StringComparer.Ordinal);
        var points = rules.Where(r => r.Required && !uploaded.Contains(r.Code))
            .Select(r => new CopilotPoint(MissingDocument, r.Code))
            .ToList();
        if (report.Status == "PENDING")
        {
            points.Add(new CopilotPoint(PreCheckPending));
        }

        points.AddRange(report.Documents.SelectMany(d => d.Findings
            .Where(f => f.Severity == PreCheckEndpoints.Warning)
            .Select(f => new CopilotPoint(f.Code, d.DeclaredType, f.Field, d.FileName))));
        return points;
    }

    /// <summary>Text values with every digit masked; numbers, booleans and locations are left out.</summary>
    internal static Dictionary<string, string> RedactedForm(Dictionary<string, JsonElement>? form) =>
        (form ?? []).Where(e => e.Value.ValueKind == JsonValueKind.String && e.Value.GetString() is { Length: > 0 })
            .ToDictionary(e => e.Key, e => FieldExtractor.Redact(e.Value.GetString()!, null, 500));
}
