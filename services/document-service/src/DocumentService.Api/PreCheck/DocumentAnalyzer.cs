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
        // case-service locks the documents over HTTP just before it commits the submission: a file uploaded in
        // between was accepted (the case was still a draft) and would stay unlocked, so the citizen could delete it.
        await db.Documents
            .Where(d => d.CaseId == caseId && !d.Locked)
            .ExecuteUpdateAsync(s => s.SetProperty(d => d.Locked, true), ct);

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
        byte[] content;
        try
        {
            content = await ReadAsync(document, ct);
        }
        catch (FileNotFoundException ex)
        {
            return Failed(document, ex); // gone for good: nothing to analyze, and the other documents go on
        }

        // Any other storage error is let through: the consumer tries the handler again, the documents analyzed so far
        // stay recorded, and this one still waits for its analysis instead of being marked failed for a blip.
        try
        {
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
        catch (Exception ex) when (!ct.IsCancellationRequested)
        {
            // The file itself cannot be read or understood: trying again gives the same answer.
            return Failed(document, ex);
        }
    }

    private async Task<byte[]> ReadAsync(StoredDocument document, CancellationToken ct)
    {
        await using var stream = await storage.GetAsync(document.ObjectKey, ct);
        using var buffer = new MemoryStream();
        await stream.CopyToAsync(buffer, ct);
        return buffer.ToArray();
    }

    private DocumentAnalysis Failed(StoredDocument document, Exception ex)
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
