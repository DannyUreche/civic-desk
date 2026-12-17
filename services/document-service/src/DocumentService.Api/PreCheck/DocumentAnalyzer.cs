using DocumentService.Api.Configuration;
using DocumentService.Api.Documents;
using DocumentService.Api.Observability;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace DocumentService.Api.PreCheck;

/// <summary>
/// Runs the pre-check on every document of a submitted case: text extraction, deterministic field checks,
/// classification. Stores one <see cref="DocumentAnalysis"/> per document; already analyzed documents are
/// skipped, so a redelivered event is harmless.
/// </summary>
public sealed class DocumentAnalyzer(
    DocumentsDbContext db,
    IDocumentStorage storage,
    TextExtractor extractor,
    IDocumentClassifier classifier,
    IOptions<PreCheckOptions> options,
    TimeProvider time,
    ILogger<DocumentAnalyzer> log)
{
    public async Task<int> AnalyzeCaseAsync(Guid caseId, string? applicantName, CancellationToken ct)
    {
        var done = await db.Analyses.Where(a => a.CaseId == caseId).Select(a => a.DocumentId).ToListAsync(ct);
        var documents = await db.Documents
            .Where(d => d.CaseId == caseId && !done.Contains(d.Id))
            .OrderBy(d => d.UploadedAt)
            .ToListAsync(ct);

        foreach (var document in documents)
        {
            db.Analyses.Add(await AnalyzeAsync(document, applicantName, ct));
            await db.SaveChangesAsync(ct);
        }

        log.CaseAnalyzed(caseId, documents.Count);
        return documents.Count;
    }

    private async Task<DocumentAnalysis> AnalyzeAsync(StoredDocument document, string? applicantName, CancellationToken ct)
    {
        var settings = options.Value;
        try
        {
            byte[] content;
            await using (var stream = await storage.GetAsync(document.ObjectKey, ct))
            using (var buffer = new MemoryStream())
            {
                await stream.CopyToAsync(buffer, ct);
                content = buffer.ToArray();
            }

            var text = await extractor.ExtractAsync(content, document.ContentType, ct);
            var fromImage = document.ContentType.StartsWith("image/", StringComparison.Ordinal);
            var classification = await classifier.ClassifyAsync(
                new ClassificationRequest(
                    FieldExtractor.Redact(text.Text, applicantName, settings.MaxClassifierChars), fromImage, document.DocumentType),
                ct);

            AppMetrics.DocumentsAnalyzed.WithLabels(classification.Classifier, "completed").Inc();
            return new DocumentAnalysis
            {
                Id = Guid.NewGuid(),
                DocumentId = document.Id,
                CaseId = document.CaseId,
                Status = AnalysisStatus.Completed,
                TextSource = text.Source,
                OcrConfidence = text.OcrConfidence,
                TextLength = text.Text.Trim().Length,
                DetectedType = classification.DocumentType,
                TypeConfidence = classification.Confidence,
                Classifier = classification.Classifier,
                Summary = classification.Summary,
                ClassifierIssues = classification.Issues.ToList(),
                NumberFingerprints = FieldExtractor.Numbers(text.Text)
                    .Select(n => FieldExtractor.Fingerprint(n, settings.HashKey))
                    .ToList(),
                ApplicantNameFound = string.IsNullOrWhiteSpace(applicantName) || text.Text.Length == 0
                    ? null
                    : FieldExtractor.ContainsName(text.Text, applicantName),
                ExpiresOn = classification.DocumentType == DocumentTypes.IdCard ? FieldExtractor.ExpiryDate(text.Text) : null,
                AnalyzedAt = time.GetUtcNow(),
            };
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            log.DocumentAnalysisFailed(ex, document.Id);
            AppMetrics.DocumentsAnalyzed.WithLabels(HeuristicClassifier.Name, "failed").Inc();
            return new DocumentAnalysis
            {
                Id = Guid.NewGuid(),
                DocumentId = document.Id,
                CaseId = document.CaseId,
                Status = AnalysisStatus.Failed,
                Classifier = HeuristicClassifier.Name,
                Error = ex.Message.Length > 1000 ? ex.Message[..1000] : ex.Message,
                AnalyzedAt = time.GetUtcNow(),
            };
        }
    }
}
