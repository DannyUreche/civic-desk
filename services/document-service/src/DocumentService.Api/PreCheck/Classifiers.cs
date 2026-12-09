namespace DocumentService.Api.PreCheck;

/// <summary>Document types the pre-check recognizes; the same codes as the request types' required documents.</summary>
public static class DocumentTypes
{
    public const string IdCard = "ID_CARD";
    public const string PropertyDeed = "PROPERTY_DEED";
    public const string LandBookExtract = "LAND_BOOK_EXTRACT";
    public const string SitePlan = "SITE_PLAN";
    public const string Photo = "PHOTO";
    public const string Other = "OTHER";

    public static readonly IReadOnlyList<string> All = [IdCard, PropertyDeed, LandBookExtract, SitePlan, Photo, Other];
}

/// <summary>Problems a classifier may notice in the text itself.</summary>
public static class ClassifierIssues
{
    public const string Unreadable = "UNREADABLE";
    public const string Incomplete = "INCOMPLETE";
    public const string NotADocument = "NOT_A_DOCUMENT";

    public static readonly IReadOnlyList<string> All = [Unreadable, Incomplete, NotADocument];
}

public sealed record Classification(string DocumentType, double Confidence, IReadOnlyList<string> Issues, string? Summary, string Classifier);

/// <param name="RedactedText">Text with digits masked and the applicant's name removed.</param>
/// <param name="FromImage">True for photos and scans (a photo may legitimately contain no text).</param>
public sealed record ClassificationRequest(string RedactedText, bool FromImage, string DeclaredType);

public interface IDocumentClassifier
{
    Task<Classification> ClassifyAsync(ClassificationRequest request, CancellationToken ct);
}

/// <summary>
/// Keyword rules, no network. Always available: the default without an API key, and the fallback when
/// the AI classifier fails.
/// </summary>
public sealed class HeuristicClassifier : IDocumentClassifier
{
    public const string Name = "heuristic";

    private static readonly (string Type, string[] Keywords)[] Rules =
    [
        (DocumentTypes.IdCard, ["CARTE DE IDENTITATE", "IDENTITY CARD", "CARTE D'IDENTITE", "ROMANIA", "CNP", "VALABILITATE", "DOMICILIU"]),
        (DocumentTypes.LandBookExtract, ["EXTRAS DE CARTE FUNCIARA", "CARTE FUNCIARA", "ANCPI", "OFICIUL DE CADASTRU"]),
        (DocumentTypes.PropertyDeed, ["CONTRACT DE VANZARE", "ACT DE PROPRIETATE", "TITLU DE PROPRIETATE", "NOTAR", "VANZATOR", "CUMPARATOR"]),
        (DocumentTypes.SitePlan, ["PLAN DE SITUATIE", "PLAN DE INCADRARE", "SCARA 1:", "STEREO 70"]),
    ];

    public Task<Classification> ClassifyAsync(ClassificationRequest request, CancellationToken ct)
    {
        var text = FieldExtractor.Normalize(request.RedactedText);
        var letters = text.Count(char.IsLetter);

        if (letters < 20)
        {
            // An image with (almost) no text is a photo; a document without text cannot be checked.
            return Task.FromResult(request.FromImage
                ? new Classification(DocumentTypes.Photo, 0.6, [], null, Name)
                : new Classification(DocumentTypes.Other, 0.3, [ClassifierIssues.Unreadable], null, Name));
        }

        var best = Rules
            .Select(rule => (rule.Type, Hits: rule.Keywords.Count(text.Contains)))
            .OrderByDescending(r => r.Hits)
            .First();
        return Task.FromResult(best.Hits == 0
            ? new Classification(DocumentTypes.Other, 0.4, [], null, Name)
            : new Classification(best.Type, Math.Min(0.95, 0.45 + 0.15 * best.Hits), [], null, Name));
    }
}
