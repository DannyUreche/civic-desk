using System.Threading.RateLimiting;
using DocumentService.Api.Cases;
using Microsoft.AspNetCore.Http.HttpResults;

namespace DocumentService.Api.Assistant;

/// <summary>Public assistant that helps visitors find the right service (ADR 0020). Anonymous and rate limited.</summary>
public static class AssistantEndpoints
{
    public const string RateLimit = "public-assistant";
    public const int MaxQuestionLength = 500;

    public static void AddAssistantRateLimit(this IServiceCollection services) =>
        services.AddRateLimiter(o => o.AddPolicy(RateLimit, http => RateLimitPartition.GetFixedWindowLimiter(
            http.Connection.RemoteIpAddress?.ToString() ?? "unknown",
            _ => new FixedWindowRateLimiterOptions { PermitLimit = 10, Window = TimeSpan.FromMinutes(1) })));

    public static void MapAssistantEndpoints(this IEndpointRouteBuilder app) =>
        app.MapPost("/api/public/assistant", Ask).AllowAnonymous().RequireRateLimiting(RateLimit);

    private static async Task<Results<Ok<AssistantReply>, ProblemHttpResult>> Ask(
        AssistantQuestion body, ICaseServiceClient cases, ICitizenAssistant assistant, CancellationToken ct)
    {
        var question = body.Question?.Trim() ?? "";
        var error = question.Length == 0 ? "REQUIRED" : question.Length > MaxQuestionLength ? "TOO_LONG" : null;
        if (error is not null)
        {
            return TypedResults.Problem(
                detail: "Validation failed",
                statusCode: StatusCodes.Status422UnprocessableEntity,
                extensions: new Dictionary<string, object?>
                {
                    ["code"] = "VALIDATION_FAILED",
                    ["errors"] = new[] { new { field = "question", code = error } },
                });
        }

        var language = body.Language == "en" ? "en" : "ro";
        var catalog = await cases.GetCatalogAsync(ct);
        var reply = await assistant.AnswerAsync(question, language, catalog, ct);
        return TypedResults.Ok(reply);
    }
}
