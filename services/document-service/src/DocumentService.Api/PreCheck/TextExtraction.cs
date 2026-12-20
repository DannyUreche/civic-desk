using DocumentService.Api.Configuration;
using Microsoft.Extensions.Options;
using Tesseract;
using UglyToad.PdfPig;

namespace DocumentService.Api.PreCheck;

public sealed record ExtractedText(string Text, TextSource Source, float? OcrConfidence)
{
    public static readonly ExtractedText Empty = new("", TextSource.None, null);

    /// <summary>An image that was not decoded (too large, or not a valid PNG/JPEG): no text, so unreadable.</summary>
    public static readonly ExtractedText UnreadableImage = new("", TextSource.Ocr, 0);

    /// <summary>A PDF that decodes to more than the budget: not read, so unreadable.</summary>
    public static readonly ExtractedText UnreadablePdf = new("", TextSource.PdfText, null) { Pages = 0 };

    /// <summary>Pages of a PDF (0 when it was not read); an image is one page.</summary>
    public int Pages { get; init; } = 1;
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
            Pix decoded;
            try
            {
                decoded = Pix.LoadFromMemory(image);
            }
            catch (IOException)
            {
                // The header passed the signature check but the image does not decode (truncated, corrupt).
                return ExtractedText.UnreadableImage;
            }

            using var pix = decoded;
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

/// <summary>
/// Chooses how to get text out of a file: the PDF text layer, or OCR for images. Bounded, because the files come
/// from citizens: images too large to decode are not decoded, a PDF is read within a decoding budget and two at a
/// time, and only the first pages and characters are read.
/// </summary>
public sealed class TextExtractor(IOcrEngine ocr, ILogger<TextExtractor> log) : IDisposable
{
    /// <summary>Identity cards and certificates are a few pages; the start of a document identifies it.</summary>
    public const int MaxPdfPages = 20;

    public const int MaxTextLength = 100_000;

    /// <summary>
    /// What the streams of one PDF may decode to (<see cref="PdfDecodeBudget"/>). Text documents need a few hundred
    /// kilobytes, fonts included; reading costs about twenty times the decoded size again (8 MB of drawing
    /// operators take some 160 MB of objects), so this also bounds the memory of a read.
    /// </summary>
    public const long MaxPdfDecodedBytes = 8 << 20;

    /// <summary>PDFs read at the same time: uploads arrive in parallel, and each read may take its budget's memory.</summary>
    private const int ConcurrentPdfReads = 2;

    private readonly SemaphoreSlim _pdfGate = new(ConcurrentPdfReads, ConcurrentPdfReads);

    public async Task<ExtractedText> ExtractAsync(byte[] content, string contentType, CancellationToken ct) =>
        contentType switch
        {
            "image/png" or "image/jpeg" => await FromImageAsync(content, contentType, ct),
            // Scanned PDFs have no text layer and come back empty: the pre-check reports them as unreadable
            // instead of rasterizing pages (ADR 0013).
            "application/pdf" => await FromPdfAsync(content, ct),
            _ => ExtractedText.Empty,
        };

    private async Task<ExtractedText> FromImageAsync(byte[] content, string contentType, CancellationToken ct)
    {
        if (!ImageSize.IsWithinLimits(content, contentType))
        {
            var size = ImageSize.Read(content, contentType);
            log.ImageNotDecoded(contentType, size?.Width ?? 0, size?.Height ?? 0);
            return ExtractedText.UnreadableImage;
        }

        var text = await ocr.RecognizeAsync(content, ct);
        return text with { Text = Cut(text.Text) };
    }

    private async Task<ExtractedText> FromPdfAsync(byte[] content, CancellationToken ct)
    {
        await _pdfGate.WaitAsync(ct);
        try
        {
            return FromPdf(content);
        }
        finally
        {
            _pdfGate.Release();
        }
    }

    private ExtractedText FromPdf(byte[] content)
    {
        var budget = new PdfDecodeBudget(MaxPdfDecodedBytes);
        try
        {
            using var pdf = PdfDocument.Open(content, new ParsingOptions { FilterProvider = budget });
            var text = string.Join('\n', pdf.GetPages()
                .Take(MaxPdfPages)
                .Select(page => string.Join(' ', page.GetWords().Select(w => w.Text))));
            if (!budget.Exceeded)
            {
                return new ExtractedText(Cut(text), TextSource.PdfText, null) { Pages = pdf.NumberOfPages };
            }
        }
        catch (Exception) when (budget.Exceeded)
        {
            // PdfTooLargeException, possibly wrapped by PdfPig.
        }

        log.PdfNotDecoded(content.Length, MaxPdfDecodedBytes);
        return ExtractedText.UnreadablePdf;
    }

    private static string Cut(string text) => text.Length > MaxTextLength ? text[..MaxTextLength] : text;

    public void Dispose() => _pdfGate.Dispose();
}
