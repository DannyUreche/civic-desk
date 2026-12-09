namespace DocumentService.Api.PreCheck;

public enum AnalysisStatus { Completed, Failed }

public enum TextSource { None, Ocr, PdfText }

/// <summary>
/// What the pre-check learned about one document (ADR 0013). The extracted text itself is not stored:
/// only the conclusions, and keyed fingerprints of the numbers found, for comparison with the form.
/// </summary>
public sealed class DocumentAnalysis
{
    public Guid Id { get; init; }
    public Guid DocumentId { get; init; }
    public Guid CaseId { get; init; }
    public AnalysisStatus Status { get; set; }
    public TextSource TextSource { get; set; }
    /// <summary>Tesseract mean confidence, 0-100; null for PDF text.</summary>
    public float? OcrConfidence { get; set; }
    public int TextLength { get; set; }
    /// <summary>ID_CARD, PROPERTY_DEED, LAND_BOOK_EXTRACT, SITE_PLAN, PHOTO or OTHER.</summary>
    public string? DetectedType { get; set; }
    public double? TypeConfidence { get; set; }
    /// <summary>"heuristic" or the Claude model id.</summary>
    public required string Classifier { get; set; }
    /// <summary>Short neutral description written by the classifier (no personal data).</summary>
    public string? Summary { get; set; }
    public List<string> ClassifierIssues { get; set; } = [];
    public List<string> NumberFingerprints { get; set; } = [];
    public bool? ApplicantNameFound { get; set; }
    public DateOnly? ExpiresOn { get; set; }
    public string? Error { get; set; }
    public DateTimeOffset AnalyzedAt { get; set; }
}
