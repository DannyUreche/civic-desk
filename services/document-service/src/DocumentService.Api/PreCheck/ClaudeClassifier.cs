using System.Text.Json;
using Anthropic;
using Anthropic.Models.Beta.Messages;
using DocumentService.Api.Configuration;
using Microsoft.Extensions.Options;

namespace DocumentService.Api.PreCheck;

/// <summary>
/// Classifies a document with Claude (ADR 0013). Only redacted text is sent: digits masked, the applicant's
/// name removed, never the image. The answer is constrained to a JSON schema (structured outputs).
/// Any failure falls back to the heuristic classifier: the pre-check is advisory and must not block.
/// </summary>
public sealed class ClaudeClassifier(
    AnthropicClient client, IOptions<PreCheckOptions> options, HeuristicClassifier fallback, ILogger<ClaudeClassifier> log)
    : IDocumentClassifier
{
    private const string SystemPrompt = """
        You help clerks of a Romanian city hall check documents that citizens attach to their requests.
        You receive the text of one document, extracted by OCR or from a PDF. Digits are masked with '#'
        and the applicant's name with [NAME], so do not try to read numbers or names.

        Decide which kind of document it is:
        - ID_CARD: Romanian identity card (carte de identitate) or passport.
        - PROPERTY_DEED: deed of sale, inheritance certificate, property title, notarial contract.
        - LAND_BOOK_EXTRACT: extract from the land book (extras de carte funciară).
        - SITE_PLAN: site or location plan (plan de situație / plan de încadrare).
        - PHOTO: a photograph, little or no text.
        - OTHER: anything else.

        Report issues only when the text shows them: UNREADABLE (mostly OCR noise), INCOMPLETE (the document
        is visibly cut off or pages are missing), NOT_A_DOCUMENT (text that is clearly not an official document).
        Write a one-sentence summary in English describing the document without any personal data.
        Your answer only helps a clerk, who makes every decision; when unsure, say so with a lower confidence.
        """;

    private static readonly Dictionary<string, JsonElement> Schema = new()
    {
        ["type"] = JsonSerializer.SerializeToElement("object"),
        ["properties"] = JsonSerializer.SerializeToElement(new Dictionary<string, object>
        {
            ["documentType"] = new { type = "string", @enum = DocumentTypes.All },
            ["confidence"] = new { type = "number", description = "0 to 1" },
            ["issues"] = new { type = "array", items = new { type = "string", @enum = ClassifierIssues.All } },
            ["summary"] = new { type = "string" },
        }),
        ["required"] = JsonSerializer.SerializeToElement(new[] { "documentType", "confidence", "issues", "summary" }),
        ["additionalProperties"] = JsonSerializer.SerializeToElement(false),
    };

    public async Task<Classification> ClassifyAsync(ClassificationRequest request, CancellationToken ct)
    {
        var model = options.Value.Model;
        try
        {
            var response = await client.Beta.Messages.Create(new MessageCreateParams
            {
                Model = model,
                MaxTokens = 4096,
                // Classification needs little reasoning; Claude Opus 5.5 always thinks, effort keeps it short.
                OutputConfig = new BetaOutputConfig
                {
                    Effort = Effort.Low,
                    Format = new BetaJsonOutputFormat { Schema = Schema },
                },
                // A declined request is served again by the recommended fallback model in the same call.
                Betas = ["server-side-fallback-2026-07-01"],
                Fallbacks = new Default(),
                System = SystemPrompt,
                Messages =
                [
                    new BetaUserMessageParam
                    {
                        Content = $"""
                            Declared by the citizen as: {request.DeclaredType}
                            Source: {(request.FromImage ? "OCR of an image" : "PDF text layer")}

                            <document>
                            {request.RedactedText}
                            </document>
                            """,
                    },
                ],
            }, cancellationToken: ct);

            if (response.StopReason == "refusal")
            {
                log.ClassifierUnavailable(null, "refusal");
                return await fallback.ClassifyAsync(request, ct);
            }

            var json = response.Content.Select(b => b.Value).OfType<BetaTextBlock>().FirstOrDefault()?.Text
                ?? throw new InvalidOperationException("No text in the response");
            var answer = JsonSerializer.Deserialize<Answer>(json, JsonOptions)
                ?? throw new InvalidOperationException("Empty answer");
            return new Classification(
                DocumentTypes.All.Contains(answer.DocumentType) ? answer.DocumentType : DocumentTypes.Other,
                Math.Clamp(answer.Confidence, 0, 1),
                answer.Issues.Where(ClassifierIssues.All.Contains).Distinct().ToList(),
                answer.Summary.Length > 400 ? answer.Summary[..400] : answer.Summary,
                response.Model);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            log.ClassifierUnavailable(ex, ex.GetType().Name);
            return await fallback.ClassifyAsync(request, ct);
        }
    }

    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    private sealed record Answer(string DocumentType, double Confidence, List<string> Issues, string Summary);
}
