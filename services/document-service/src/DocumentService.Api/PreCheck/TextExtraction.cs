using DocumentService.Api.Configuration;
using Microsoft.Extensions.Options;
using Tesseract;
using UglyToad.PdfPig;

namespace DocumentService.Api.PreCheck;

public sealed record ExtractedText(string Text, TextSource Source, float? OcrConfidence)
{
    public static readonly ExtractedText Empty = new("", TextSource.None, null);
}

/// <summary>Optical character recognition of an image (PNG/JPEG).</summary>
public interface IOcrEngine
{
    Task<ExtractedText> RecognizeAsync(byte[] image, CancellationToken ct);
}

/// <summary>
/// Tesseract with the Romanian and English models. The engine is expensive to create and not thread-safe,
/// so one instance is shared and used by one document at a time.
/// </summary>
public sealed class TesseractOcrEngine(IOptions<PreCheckOptions> options) : IOcrEngine, IDisposable
{
    private readonly SemaphoreSlim _gate = new(1, 1);
    private TesseractEngine? _engine;

    public async Task<ExtractedText> RecognizeAsync(byte[] image, CancellationToken ct)
    {
        await _gate.WaitAsync(ct);
        try
        {
            _engine ??= new TesseractEngine(options.Value.TessdataPath, "ron+eng", EngineMode.Default);
            using var pix = Pix.LoadFromMemory(image);
            using var page = _engine.Process(pix);
            return new ExtractedText(page.GetText() ?? "", TextSource.Ocr, page.GetMeanConfidence() * 100);
        }
        finally
        {
            _gate.Release();
        }
    }

    public void Dispose()
    {
        _engine?.Dispose();
        _gate.Dispose();
    }
}

/// <summary>Chooses how to get text out of a file: the PDF text layer, or OCR for images.</summary>
public sealed class TextExtractor(IOcrEngine ocr)
{
    public async Task<ExtractedText> ExtractAsync(byte[] content, string contentType, CancellationToken ct) =>
        contentType switch
        {
            "image/png" or "image/jpeg" => await ocr.RecognizeAsync(content, ct),
            // Scanned PDFs have no text layer and come back empty: the pre-check reports them as unreadable
            // instead of rasterizing pages (ADR 0013).
            "application/pdf" => FromPdf(content),
            _ => ExtractedText.Empty,
        };

    private static ExtractedText FromPdf(byte[] content)
    {
        using var pdf = PdfDocument.Open(content);
        var text = string.Join('\n', pdf.GetPages().Select(page => string.Join(' ', page.GetWords().Select(w => w.Text))));
        return new ExtractedText(text, TextSource.PdfText, null);
    }
}
