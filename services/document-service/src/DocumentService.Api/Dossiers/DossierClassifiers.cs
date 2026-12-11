using System.Text.Json;
using Anthropic;
using Anthropic.Models.Beta.Messages;
using DocumentService.Api.Configuration;
using DocumentService.Api.PreCheck;
using Microsoft.Extensions.Options;

namespace DocumentService.Api.Dossiers;

/// <summary>Kinds of document a dossier may ask for; the agent recognizes the same set.</summary>
public static class DossierKinds
{
    public const string IdCard = "ID_CARD";
    public const string Cv = "CV";
    public const string Diploma = "DIPLOMA";
    public const string MedicalCertificate = "MEDICAL_CERTIFICATE";
    public const string CriminalRecord = "CRIMINAL_RECORD";
    public const string BankStatement = "BANK_STATEMENT";
    public const string LanguageCertificate = "LANGUAGE_CERTIFICATE";
    public const string DrivingLicence = "DRIVING_LICENCE";
    public const string RecommendationLetter = "RECOMMENDATION_LETTER";
    public const string Other = "OTHER";

    public static readonly IReadOnlyList<string> All =
    [
        IdCard, Cv, Diploma, MedicalCertificate, CriminalRecord, BankStatement, LanguageCertificate,
        DrivingLicence, RecommendationLetter, Other,
    ];
}

public interface IDossierClassifier
{
    Task<Classification> ClassifyAsync(ClassificationRequest request, CancellationToken ct);
}

/// <summary>Keyword rules, no network: the default without an API key and the fallback when Claude fails.</summary>
public sealed class HeuristicDossierClassifier : IDossierClassifier
{
    private static readonly (string Kind, string[] Keywords)[] Rules =
    [
        (DossierKinds.IdCard, ["CARTE DE IDENTITATE", "IDENTITY CARD", "PASAPORT", "PASSPORT", "DOMICILIU", "CNP"]),
        (DossierKinds.Cv, ["CURRICULUM VITAE", "EXPERIENTA PROFESIONALA", "WORK EXPERIENCE", "EDUCATIE SI FORMARE", "COMPETENTE", "SKILLS"]),
        (DossierKinds.Diploma, ["DIPLOMA DE", "BACALAUREAT", "LICENTA", "ABSOLVENT", "UNIVERSITATEA", "MEDIA GENERALA"]),
        (DossierKinds.MedicalCertificate, ["ADEVERINTA MEDICALA", "APT DE MUNCA", "APT PENTRU", "MEDICINA MUNCII", "FISA DE APTITUDINE", "MEDIC DE FAMILIE"]),
        (DossierKinds.CriminalRecord, ["CAZIER JUDICIAR", "CERTIFICAT DE CAZIER", "NU ARE INSCRIERI", "FARA INSCRIERI", "CRIMINAL RECORD"]),
        (DossierKinds.BankStatement, ["EXTRAS DE CONT", "IBAN", "SOLD INITIAL", "SOLD FINAL", "BANCA", "TITULAR CONT"]),
        (DossierKinds.LanguageCertificate, ["IELTS", "TOEFL", "CAMBRIDGE", "CEFR", "GOETHE", "DELF", "LANGUAGE CERTIFICATE"]),
        (DossierKinds.DrivingLicence, ["PERMIS DE CONDUCERE", "DRIVING LICENCE", "DRIVING LICENSE", "CATEGORIA"]),
        (DossierKinds.RecommendationLetter, ["SCRISOARE DE RECOMANDARE", "RECOMAND CU", "LETTER OF RECOMMENDATION", "TO WHOM IT MAY CONCERN"]),
    ];

    public Task<Classification> ClassifyAsync(ClassificationRequest request, CancellationToken ct)
    {
        var text = FieldExtractor.Normalize(request.RedactedText);
        if (text.Count(char.IsLetter) < 20)
        {
            return Task.FromResult(new Classification(DossierKinds.Other, 0.3, [ClassifierIssues.Unreadable], null, HeuristicClassifier.Name));
        }

        var best = Rules
            .Select(rule => (rule.Kind, Hits: rule.Keywords.Count(text.Contains)))
            .OrderByDescending(r => r.Hits)
            .First();
        return Task.FromResult(best.Hits == 0
            ? new Classification(DossierKinds.Other, 0.4, [], null, HeuristicClassifier.Name)
            : new Classification(best.Kind, Math.Min(0.95, 0.5 + 0.15 * best.Hits), [], null, HeuristicClassifier.Name));
    }
}

/// <summary>
/// Recognizes the kind of a dossier document with Claude. As in ADR 0013 only redacted text leaves the
/// service (digits masked, the candidate's name removed) and the answer is constrained to a JSON schema.
/// Dates, page counts and names are checked by code, not by the model.
/// </summary>
public sealed class ClaudeDossierClassifier(
    AnthropicClient client, IOptions<PreCheckOptions> options, HeuristicDossierClassifier fallback,
    ILogger<ClaudeDossierClassifier> log) : IDossierClassifier
{
    private const string SystemPrompt = """
        You help organizations in Romania check the documents candidates put in an application file
        (for example a hiring file). You receive the text of one document, extracted by OCR or from a PDF.
        Digits are masked with '#' and the candidate's name with [NAME]: do not try to read numbers or names.

        Decide which kind of document it is:
        - ID_CARD: identity card or passport.
        - CV: curriculum vitae / résumé.
        - DIPLOMA: school or university diploma (bacalaureat, licență, master), with or without the grades.
        - MEDICAL_CERTIFICATE: medical certificate, e.g. "apt de muncă" from a family doctor or occupational medicine.
        - CRIMINAL_RECORD: criminal record certificate (certificat de cazier judiciar).
        - BANK_STATEMENT: bank statement or a bank's confirmation of an account (IBAN).
        - LANGUAGE_CERTIFICATE: language certificate (Cambridge, IELTS, TOEFL, Goethe, DELF...).
        - DRIVING_LICENCE: driving licence.
        - RECOMMENDATION_LETTER: letter of recommendation or reference.
        - OTHER: anything else.

        Report issues only when the text shows them: UNREADABLE (mostly OCR noise), INCOMPLETE (visibly cut off,
        or only one side of a two-sided document such as a diploma without its back), NOT_A_DOCUMENT.
        Write a one-sentence neutral summary in English without personal data.
        A person makes every decision; when unsure, give a lower confidence.
        """;

    private static readonly Dictionary<string, JsonElement> Schema = new()
    {
        ["type"] = JsonSerializer.SerializeToElement("object"),
        ["properties"] = JsonSerializer.SerializeToElement(new Dictionary<string, object>
        {
            ["kind"] = new { type = "string", @enum = DossierKinds.All },
            ["confidence"] = new { type = "number", description = "0 to 1" },
            ["issues"] = new { type = "array", items = new { type = "string", @enum = ClassifierIssues.All } },
            ["summary"] = new { type = "string" },
        }),
        ["required"] = JsonSerializer.SerializeToElement(new[] { "kind", "confidence", "issues", "summary" }),
        ["additionalProperties"] = JsonSerializer.SerializeToElement(false),
    };

    public async Task<Classification> ClassifyAsync(ClassificationRequest request, CancellationToken ct)
    {
        try
        {
            var response = await client.Beta.Messages.Create(new MessageCreateParams
            {
                Model = options.Value.Model,
                MaxTokens = 4096,
                OutputConfig = new BetaOutputConfig
                {
                    Effort = Effort.Low,
                    Format = new BetaJsonOutputFormat { Schema = Schema },
                },
                Betas = ["server-side-fallback-2026-07-01"],
                Fallbacks = new Default(),
                System = SystemPrompt,
                Messages =
                [
                    new BetaUserMessageParam
                    {
                        Content = $"""
                            Expected by the organization: {request.DeclaredType}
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
                DossierKinds.All.Contains(answer.Kind) ? answer.Kind : DossierKinds.Other,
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

    private sealed record Answer(string Kind, double Confidence, List<string> Issues, string Summary);
}
