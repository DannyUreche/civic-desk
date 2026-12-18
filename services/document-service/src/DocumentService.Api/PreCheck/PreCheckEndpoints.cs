using System.Text.Json;
using DocumentService.Api.Auth;
using DocumentService.Api.Cases;
using DocumentService.Api.Configuration;
using DocumentService.Api.Documents;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace DocumentService.Api.PreCheck;

public sealed record Finding(string Code, string Severity, string? Field = null);

public sealed record DocumentPreCheck(
    Guid DocumentId,
    string FileName,
    string DeclaredType,
    string Status,
    string? DetectedType,
    double? TypeConfidence,
    string? Classifier,
    string? Summary,
    DateOnly? ExpiresOn,
    IReadOnlyList<Finding> Findings);

public sealed record PreCheckReport(string Status, int WarningCount, IReadOnlyList<DocumentPreCheck> Documents);

/// <summary>
/// The pre-check report for a clerk (ADR 0013). Stored analyses are compared with the case form at read
/// time, so a form corrected after a request for information is checked again without new OCR.
/// </summary>
public static class PreCheckEndpoints
{
    public const string Warning = "WARNING";
    public const string Info = "INFO";

    /// <summary>Form fields holding identifiers that should appear in a given kind of document.</summary>
    private static readonly (string Field, string[] DocumentTypes)[] IdentifierFields =
    [
        ("cnp", [DocumentTypes.IdCard]),
        ("cadastralNumber", [DocumentTypes.PropertyDeed, DocumentTypes.LandBookExtract]),
        ("landBookNumber", [DocumentTypes.LandBookExtract, DocumentTypes.PropertyDeed]),
    ];

    private const float LowOcrConfidence = 60;

    public static void MapPreCheckEndpoints(this IEndpointRouteBuilder app)
    {
        app.MapGet("/api/staff/documents/pre-check", GetReport).RequireAuthorization(KeycloakRoles.Staff);
    }

    private static async Task<Results<Ok<PreCheckReport>, NotFound>> GetReport(
        HttpContext http, [FromQuery] Guid caseId, ICaseServiceClient cases, DocumentsDbContext db,
        IOptions<PreCheckOptions> options, TimeProvider time, CancellationToken ct)
    {
        var token = await http.GetTokenAsync("access_token") ?? "";
        if (await cases.GetStaffCaseAsync(caseId, token, ct) is not { } staffCase)
        {
            return TypedResults.NotFound();
        }

        return TypedResults.Ok(await BuildReportAsync(staffCase, db, options.Value, time, ct));
    }

    /// <summary>The report of a case the caller may read (checked by the caller); also feeds the copilot.</summary>
    public static async Task<PreCheckReport> BuildReportAsync(
        StaffCase staffCase, DocumentsDbContext db, PreCheckOptions options, TimeProvider time, CancellationToken ct)
    {
        var caseId = staffCase.Id;
        var documents = await db.Documents.Where(d => d.CaseId == caseId).OrderBy(d => d.UploadedAt).ToListAsync(ct);
        var analyses = await db.Analyses.Where(a => a.CaseId == caseId).ToDictionaryAsync(a => a.DocumentId, ct);
        var referenceDate = DateOnly.FromDateTime((staffCase.SubmittedAt ?? time.GetUtcNow()).UtcDateTime);

        var results = documents
            .Select(d => Evaluate(d, analyses.GetValueOrDefault(d.Id), staffCase.FormData, referenceDate, options.HashKey))
            .ToList();
        var pending = results.Any(r => r.Status == "PENDING");
        var warnings = results.Sum(r => r.Findings.Count(f => f.Severity == Warning));
        return new PreCheckReport(pending ? "PENDING" : warnings > 0 ? "NEEDS_ATTENTION" : "OK", warnings, results);
    }

    internal static DocumentPreCheck Evaluate(
        StoredDocument document, DocumentAnalysis? analysis, Dictionary<string, JsonElement>? form, DateOnly referenceDate,
        string hashKey)
    {
        DocumentPreCheck Result(string status, IReadOnlyList<Finding> findings) => new(
            document.Id, document.FileName, document.DocumentType, status, analysis?.DetectedType, analysis?.TypeConfidence,
            analysis?.Classifier, analysis?.Summary, analysis?.ExpiresOn, findings);

        if (analysis is null)
        {
            return Result("PENDING", []);
        }

        if (analysis.Status == AnalysisStatus.Failed)
        {
            return Result("FAILED", [new Finding("ANALYSIS_FAILED", Warning)]);
        }

        var findings = new List<Finding>();
        var declaredKnown = DocumentTypes.All.Contains(document.DocumentType);
        var hasText = analysis.TextLength >= 30;

        if (!hasText && document.DocumentType != DocumentTypes.Photo)
        {
            findings.Add(new Finding("NO_TEXT", Warning));
        }
        else if (analysis.OcrConfidence is < LowOcrConfidence && document.DocumentType != DocumentTypes.Photo)
        {
            findings.Add(new Finding("LOW_QUALITY", Warning));
        }

        if (declaredKnown && analysis.DetectedType is { } detected && detected != DocumentTypes.Other)
        {
            findings.Add(detected == document.DocumentType
                ? new Finding("TYPE_MATCH", Info)
                : new Finding("TYPE_MISMATCH", Warning));
        }

        if (analysis.ExpiresOn is { } expires)
        {
            findings.Add(expires < referenceDate ? new Finding("EXPIRED", Warning) : new Finding("VALID", Info));
        }

        foreach (var (field, types) in IdentifierFields)
        {
            if (!types.Contains(document.DocumentType) || !hasText
                || form?.GetValueOrDefault(field) is not { ValueKind: JsonValueKind.String or JsonValueKind.Number } value)
            {
                continue;
            }

            var digits = FieldExtractor.Digits(value.ToString());
            if (digits.Length < 4)
            {
                continue;
            }

            findings.Add(analysis.NumberFingerprints.Contains(FieldExtractor.Fingerprint(digits, hashKey))
                ? new Finding("NUMBER_MATCH", Info, field)
                : new Finding("NUMBER_NOT_FOUND", Warning, field));
        }

        if (document.DocumentType == DocumentTypes.IdCard && analysis.ApplicantNameFound is false)
        {
            findings.Add(new Finding("NAME_NOT_FOUND", Warning));
        }

        findings.AddRange(analysis.ClassifierIssues.Select(issue => new Finding("AI_" + issue, Warning)));
        return Result("COMPLETED", findings);
    }
}
