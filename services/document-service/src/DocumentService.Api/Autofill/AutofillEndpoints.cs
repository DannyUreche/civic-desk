using System.Threading.RateLimiting;
using DocumentService.Api.Auth;
using DocumentService.Api.Documents;
using DocumentService.Api.Dossiers;
using DocumentService.Api.PreCheck;
using Microsoft.AspNetCore.Http.HttpResults;

namespace DocumentService.Api.Autofill;

public sealed record IdCardReadResponse(IdCardData Data, TextSource Source, float? OcrConfidence);

/// <summary>
/// <c>POST /api/documents/read-id</c> (ADR 0027): reads an identity card so the form can fill itself. The file is
/// read in memory and dropped: nothing is stored, logged or sent to an outside service, and the citizen still
/// checks every value before saving. Limited to 10 reads a minute per user (OCR is the expensive part).
/// </summary>
public static class AutofillEndpoints
{
    public const string RateLimit = "id-card-read";

    private static readonly HashSet<string> AcceptedTypes = ["application/pdf", "image/jpeg", "image/png"];

    public static void AddAutofillRateLimit(this IServiceCollection services) =>
        services.AddRateLimiter(o => o.AddPolicy(RateLimit, http => RateLimitPartition.GetFixedWindowLimiter(
            http.User.Identity?.IsAuthenticated == true ? http.User.UserId() : "anonymous",
            _ => new FixedWindowRateLimiterOptions { PermitLimit = 10, Window = TimeSpan.FromMinutes(1) })));

    public static void MapAutofillEndpoints(this IEndpointRouteBuilder app) =>
        app.MapPost("/api/documents/read-id", Read)
            .RequireAuthorization(KeycloakRoles.Citizen)
            .RequireRateLimiting(RateLimit)
            .DisableAntiforgery(); // bearer tokens: no CSRF risk

    private static async Task<Results<Ok<IdCardReadResponse>, ProblemHttpResult>> Read(
        IFormFile file, TextExtractor extractor, TimeProvider time, CancellationToken ct)
    {
        if (file.Length == 0)
        {
            return Invalid("EMPTY_FILE");
        }

        if (file.Length > DossierEndpoints.MaxFileBytes)
        {
            return Invalid("FILE_TOO_LARGE");
        }

        await using var buffer = new MemoryStream((int)file.Length);
        await file.CopyToAsync(buffer, ct);
        var content = buffer.ToArray();
        var contentType = FileSignature.Detect(content.AsSpan(0, Math.Min(content.Length, FileSignature.HeaderLength)));
        if (contentType is null || !AcceptedTypes.Contains(contentType))
        {
            return Invalid("UNSUPPORTED_FILE_TYPE");
        }

        var text = await extractor.ExtractAsync(content, contentType, ct);
        var today = DateOnly.FromDateTime(time.GetLocalNow().DateTime);
        return TypedResults.Ok(new IdCardReadResponse(IdCardReader.Read(text.Text, today), text.Source, text.OcrConfidence));
    }

    private static ProblemHttpResult Invalid(string code) =>
        TypedResults.Problem(
            detail: "Validation failed",
            statusCode: StatusCodes.Status422UnprocessableEntity,
            extensions: new Dictionary<string, object?>
            {
                ["code"] = "VALIDATION_FAILED",
                ["errors"] = new[] { new { field = "file", code } },
            });
}
