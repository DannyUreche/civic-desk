using DocumentService.Api.PreCheck;

namespace DocumentService.Api.Tests.Infrastructure;

/// <summary>Returns preset text instead of running Tesseract (the real engine has its own Windows-only test).</summary>
public sealed class FakeOcrEngine : IOcrEngine
{
    public string Text { get; set; } = "";

    public float Confidence { get; set; } = 90;

    public Task<ExtractedText> RecognizeAsync(byte[] image, CancellationToken ct) =>
        Task.FromResult(new ExtractedText(Text, TextSource.Ocr, Confidence));
}
