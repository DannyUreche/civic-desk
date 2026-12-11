using DocumentService.Api.Configuration;
using DocumentService.Api.PreCheck;
using Microsoft.Extensions.Options;
using UglyToad.PdfPig;

namespace DocumentService.Api.Dossiers;

public static class Severity
{
    public const string Error = "ERROR";
    public const string Warning = "WARNING";
    public const string Info = "INFO";
}

public sealed record DossierCheck(
    CheckStatus Status, string? DetectedKind, double? KindConfidence, string Classifier, List<DossierFinding> Findings);

/// <summary>What the agent knows about one uploaded file before applying the requirement's rules.</summary>
public sealed record DocumentFacts(string Text, int Pages, Classification Classification);

/// <summary>
/// The dossier agent (ADR 0018): reads a file (PDF text or OCR), lets the classifier recognize its kind, then
/// checks the organization's rules in code: dates, validity, page count, the candidate's name. Its verdict
/// is advice for the candidate and the organization; it never rejects anyone.
/// </summary>
public sealed class DossierChecker(
    TextExtractor extractor, IDossierClassifier classifier, IOptions<PreCheckOptions> options, TimeProvider time,
    ILogger<DossierChecker> log)
{
    /// <summary>Kind recognized with at least this confidence and different from the one asked: an error.</summary>
    public const double ConfidentKind = 0.6;

    public async Task<DossierCheck> CheckAsync(
        byte[] content, string contentType, DossierRequirement requirement, string applicantName, CancellationToken ct)
    {
        try
        {
            var text = await extractor.ExtractAsync(content, contentType, ct);
            var classification = await classifier.ClassifyAsync(
                new ClassificationRequest(
                    FieldExtractor.Redact(text.Text, applicantName, options.Value.MaxClassifierChars),
                    contentType.StartsWith("image/", StringComparison.Ordinal),
                    requirement.Kind),
                ct);
            var facts = new DocumentFacts(text.Text, CountPages(content, contentType), classification);
            return Evaluate(requirement, facts, applicantName, DateOnly.FromDateTime(time.GetUtcNow().Date));
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            log.DossierCheckFailed(ex, requirement.Id);
            return new DossierCheck(CheckStatus.Warning, null, null, HeuristicClassifier.Name,
                [new DossierFinding("CHECK_FAILED", Severity.Warning)]);
        }
    }

    /// <summary>The rules, without I/O: what a requirement asks for, compared with what the file shows.</summary>
    public static DossierCheck Evaluate(DossierRequirement requirement, DocumentFacts facts, string applicantName, DateOnly today)
    {
        var findings = new List<DossierFinding>();
        var classification = facts.Classification;
        var readable = facts.Text.Count(char.IsLetter) >= 20
            && !classification.Issues.Contains(ClassifierIssues.Unreadable);

        if (requirement.MaxPages is { } maxPages && facts.Pages > maxPages)
        {
            findings.Add(new DossierFinding("TOO_MANY_PAGES", Severity.Error, Limit: maxPages, Count: facts.Pages));
        }

        if (!readable)
        {
            // Nothing else can be checked: the organization will look at it themselves.
            findings.Add(new DossierFinding("UNREADABLE", Severity.Warning));
            return Result(findings, classification);
        }

        if (requirement.Kind != DossierKinds.Other)
        {
            if (classification.DocumentType == requirement.Kind)
            {
                findings.Add(new DossierFinding("KIND_MATCH", Severity.Info, Kind: requirement.Kind));
            }
            else if (classification.DocumentType != DossierKinds.Other && classification.Confidence >= ConfidentKind)
            {
                findings.Add(new DossierFinding("WRONG_KIND", Severity.Error, Kind: classification.DocumentType));
            }
            else
            {
                findings.Add(new DossierFinding("KIND_UNCERTAIN", Severity.Warning));
            }
        }

        if (classification.Issues.Contains(ClassifierIssues.Incomplete))
        {
            findings.Add(new DossierFinding("INCOMPLETE", Severity.Warning));
        }

        if (requirement.MustBeValid)
        {
            // Only identity documents always carry an expiry date; elsewhere an unmarked date proves nothing.
            var expiry = FieldExtractor.ExpiryDate(facts.Text, markedOnly: requirement.Kind != DossierKinds.IdCard);
            findings.Add(expiry switch
            {
                null => new DossierFinding("EXPIRY_NOT_FOUND", Severity.Warning),
                { } date when date < today => new DossierFinding("EXPIRED", Severity.Error, Date: date),
                { } date => new DossierFinding("VALID_UNTIL", Severity.Info, Date: date),
            });
        }

        if (requirement.MaxAgeMonths is { } months)
        {
            var issued = FieldExtractor.IssueDate(facts.Text, today);
            findings.Add(issued switch
            {
                null => new DossierFinding("ISSUE_DATE_NOT_FOUND", Severity.Warning, Limit: months),
                { } date when date < today.AddMonths(-months) => new DossierFinding("TOO_OLD", Severity.Error, Date: date, Limit: months),
                { } date => new DossierFinding("ISSUED_ON", Severity.Info, Date: date),
            });
        }

        if (requirement.NameMustMatch)
        {
            findings.Add(FieldExtractor.ContainsName(facts.Text, applicantName)
                ? new DossierFinding("NAME_FOUND", Severity.Info)
                : new DossierFinding("NAME_NOT_FOUND", Severity.Warning));
        }

        return Result(findings, classification);
    }

    private static DossierCheck Result(List<DossierFinding> findings, Classification classification)
    {
        var status = findings.Any(f => f.Severity == Severity.Error) ? CheckStatus.Error
            : findings.Any(f => f.Severity == Severity.Warning) ? CheckStatus.Warning
            : CheckStatus.Ok;
        return new DossierCheck(status, classification.DocumentType, classification.Confidence, classification.Classifier, findings);
    }

    private static int CountPages(byte[] content, string contentType)
    {
        if (contentType != "application/pdf")
        {
            return 1;
        }

        using var pdf = PdfDocument.Open(content);
        return pdf.NumberOfPages;
    }
}
