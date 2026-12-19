using DocumentService.Api.Configuration;
using DocumentService.Api.PreCheck;
using DocumentService.Api.Tests.Infrastructure;
using Microsoft.Extensions.Options;

namespace DocumentService.Api.Tests;

/// <summary>Runs the real Tesseract engine on a fictional identity card.</summary>
public sealed class OcrTests
{
    [WindowsOnlyFact]
    public async Task ReadsTheFictionalIdCard()
    {
        using var engine = new TesseractOcrEngine(Options.Create(new PreCheckOptions()));
        var image = await File.ReadAllBytesAsync(Path.Combine(AppContext.BaseDirectory, "Fixtures", "fictional-id-card.png"));

        var result = await engine.RecognizeAsync(image, CancellationToken.None);

        Assert.Equal(TextSource.Ocr, result.Source);
        Assert.True(result.OcrConfidence > 60, $"confidence {result.OcrConfidence}");
        Assert.Contains("IDENTITATE", result.Text, StringComparison.Ordinal);
        Assert.Contains("1960101330019", FieldExtractor.Numbers(result.Text));
        Assert.Equal(new DateOnly(2031, 5, 12), FieldExtractor.ExpiryDate(result.Text));
        Assert.True(FieldExtractor.ContainsName(result.Text, "Ion Popescu"));

        // Form auto-fill (ADR 0027) reads the same scan.
        var card = DocumentService.Api.Autofill.IdCardReader.Read(result.Text, new DateOnly(2026, 12, 18));
        Assert.Equal(("Popescu", "Ion", "1960101330019"), (card.LastName, card.FirstName, card.Cnp));
        Assert.Equal("Str. Marasti 5, Suceava", card.Address);
    }

    [WindowsOnlyFact]
    public async Task ACorruptImageIsUnreadableInsteadOfAnError()
    {
        using var engine = new TesseractOcrEngine(Options.Create(new PreCheckOptions()));
        var image = await File.ReadAllBytesAsync(Path.Combine(AppContext.BaseDirectory, "Fixtures", "fictional-id-card.png"));

        // The PNG signature and header are intact; the image data is cut off.
        var result = await engine.RecognizeAsync(image[..200], CancellationToken.None);

        Assert.Equal(ExtractedText.UnreadableImage, result);
    }
}
