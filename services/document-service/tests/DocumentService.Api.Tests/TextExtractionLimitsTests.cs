using System.Buffers.Binary;
using DocumentService.Api.PreCheck;
using Microsoft.Extensions.Logging.Abstractions;
using UglyToad.PdfPig.Content;
using UglyToad.PdfPig.Core;
using UglyToad.PdfPig.Fonts.Standard14Fonts;
using UglyToad.PdfPig.Writer;

namespace DocumentService.Api.Tests;

/// <summary>Files from citizens are read within limits: no huge bitmaps, no endless PDFs.</summary>
public sealed class TextExtractionLimitsTests
{
    /// <summary>Counts the images that reach the OCR engine.</summary>
    private sealed class CountingOcr : IOcrEngine
    {
        public int Calls { get; private set; }

        public Task<ExtractedText> RecognizeAsync(byte[] image, CancellationToken ct)
        {
            Calls++;
            return Task.FromResult(new ExtractedText(new string('x', TextExtractor.MaxTextLength + 10), TextSource.Ocr, 90));
        }
    }

    private static byte[] PngHeader(uint width, uint height)
    {
        var bytes = new byte[33];
        new byte[] { 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A }.CopyTo(bytes, 0);
        BinaryPrimitives.WriteUInt32BigEndian(bytes.AsSpan(8), 13);
        "IHDR"u8.CopyTo(bytes.AsSpan(12));
        BinaryPrimitives.WriteUInt32BigEndian(bytes.AsSpan(16), width);
        BinaryPrimitives.WriteUInt32BigEndian(bytes.AsSpan(20), height);
        bytes[24] = 8; // bit depth; colour type 0 (grey) and the rest stay 0
        return bytes;
    }

    private static byte[] JpegHeader(ushort width, ushort height)
    {
        var stream = new MemoryStream();
        stream.Write([0xFF, 0xD8]); // start of image
        stream.Write([0xFF, 0xE0, 0x00, 0x10, (byte)'J', (byte)'F', (byte)'I', (byte)'F', 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]);
        stream.Write([0xFF, 0xDB, 0x00, 0x04, 0x00, 0x00]); // a (short) quantization table segment, skipped
        stream.Write([0xFF, 0xC2, 0x00, 0x11, 0x08]); // progressive frame header, 8-bit precision
        Span<byte> size = stackalloc byte[4];
        BinaryPrimitives.WriteUInt16BigEndian(size, height);
        BinaryPrimitives.WriteUInt16BigEndian(size[2..], width);
        stream.Write(size);
        stream.Write([0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01]);
        return stream.ToArray();
    }

    [Fact]
    public void ReadsTheSizeFromPngAndJpegHeaders()
    {
        Assert.Equal((1200, 800), ImageSize.Read(PngHeader(1200, 800), "image/png"));
        Assert.Equal((4032, 3024), ImageSize.Read(JpegHeader(4032, 3024), "image/jpeg"));
        Assert.True(ImageSize.IsWithinLimits(JpegHeader(4032, 3024), "image/jpeg"));

        var fixture = File.ReadAllBytes(Path.Combine(AppContext.BaseDirectory, "Fixtures", "fictional-id-card.png"));
        Assert.True(ImageSize.IsWithinLimits(fixture, "image/png"));
    }

    [Theory]
    [InlineData(20_000u, 20_000u)] // 400 megapixels: 1.6 GB as 32-bit pixels, from a file of a few hundred KB
    [InlineData(5_000u, 5_000u)] // over the pixel limit
    [InlineData(100_000u, 10u)] // one side too long
    [InlineData(0u, 10u)]
    [InlineData(uint.MaxValue, uint.MaxValue)]
    public void RefusesPngImagesTooLargeToDecode(uint width, uint height)
    {
        Assert.False(ImageSize.IsWithinLimits(PngHeader(width, height), "image/png"));
    }

    [Fact]
    public void RefusesJpegImagesTooLargeOrWithoutAFrameHeader()
    {
        Assert.False(ImageSize.IsWithinLimits(JpegHeader(65_000, 65_000), "image/jpeg"));
        Assert.False(ImageSize.IsWithinLimits([0xFF, 0xD8, 0xFF, 0xDA, 0x00, 0x08], "image/jpeg"));
        Assert.False(ImageSize.IsWithinLimits([0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x01, 0x00], "image/jpeg"));
        Assert.False(ImageSize.IsWithinLimits(PngHeader(10, 10).AsSpan(0, 20), "image/png"));
    }

    [Fact]
    public async Task AnImageTooLargeIsUnreadableWithoutReachingTheOcrEngine()
    {
        var ocr = new CountingOcr();
        var extractor = new TextExtractor(ocr, NullLogger<TextExtractor>.Instance);

        var bomb = await extractor.ExtractAsync(PngHeader(20_000, 20_000), "image/png", CancellationToken.None);
        var photo = await extractor.ExtractAsync(JpegHeader(4032, 3024), "image/jpeg", CancellationToken.None);

        Assert.Equal(1, ocr.Calls);
        Assert.Equal(ExtractedText.UnreadableImage, bomb);
        Assert.Equal(TextExtractor.MaxTextLength, photo.Text.Length);
    }

    [Fact]
    public async Task OnlyTheFirstPagesOfAPdfAreRead()
    {
        var builder = new PdfDocumentBuilder();
        var font = builder.AddStandard14Font(Standard14Font.Helvetica);
        for (var number = 1; number <= TextExtractor.MaxPdfPages + 5; number++)
        {
            builder.AddPage(PageSize.A4).AddText($"page{number}", 12, new PdfPoint(40, 700), font);
        }

        var extractor = new TextExtractor(new CountingOcr(), NullLogger<TextExtractor>.Instance);
        var text = await extractor.ExtractAsync(builder.Build(), "application/pdf", CancellationToken.None);

        Assert.Contains($"page{TextExtractor.MaxPdfPages}", text.Text, StringComparison.Ordinal);
        Assert.DoesNotContain($"page{TextExtractor.MaxPdfPages + 1}", text.Text, StringComparison.Ordinal);
    }
}
