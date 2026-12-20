using System.Buffers.Binary;
using System.IO.Compression;
using System.Text;
using DocumentService.Api.PreCheck;
using Microsoft.Extensions.Logging.Abstractions;
using UglyToad.PdfPig.Content;
using UglyToad.PdfPig.Core;
using UglyToad.PdfPig.Fonts.Standard14Fonts;
using UglyToad.PdfPig.Tokens;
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

    private const string Text = "BT /F1 12 Tf 40 700 Td (Ion) Tj ET";

    /// <summary>A one-page PDF that shows "Ion" after <paramref name="padding"/> spaces, its content encoded by <paramref name="filter"/>.</summary>
    private static byte[] PdfWithContent(string filter, long padding) => filter switch
    {
        "flate" => Pdf("/Filter /FlateDecode", Zlib(padding)),
        "lzw" => Pdf("/Filter /LZWDecode", Lzw(padding)),
        "runLength" => Pdf("/Filter /RunLengthDecode", RunLength(padding)),
        // PNG "Up" rows of the given length: one row of the text with a filter byte; a long row is padded with zeros.
        "predictor" => Pdf($"/Filter /FlateDecode /DecodeParms << /Predictor 12 /Columns {Math.Max(padding, 64)} >>",
            Zlib(0, [0, .. Encoding.ASCII.GetBytes(Text.PadRight(64))])),
        _ => throw new ArgumentOutOfRangeException(nameof(filter)),
    };

    private static byte[] Zlib(long padding, byte[]? content = null)
    {
        var output = new MemoryStream();
        using (var zlib = new ZLibStream(output, CompressionLevel.SmallestSize, leaveOpen: true))
        {
            var spaces = Enumerable.Repeat((byte)' ', 1 << 20).ToArray();
            for (var left = padding; left > 0; left -= spaces.Length)
            {
                zlib.Write(spaces, 0, (int)Math.Min(left, spaces.Length));
            }

            zlib.Write(content ?? Encoding.ASCII.GetBytes(Text));
        }

        return output.ToArray();
    }

    /// <summary>Run-length runs of 128 spaces, the text as one literal run, then the end-of-data byte.</summary>
    private static byte[] RunLength(long padding)
    {
        var output = new MemoryStream();
        for (var left = padding; left > 0; left -= 128)
        {
            output.Write([129, (byte)' ']);
        }

        output.WriteByte((byte)(Text.Length - 1));
        output.Write(Encoding.ASCII.GetBytes(Text));
        output.WriteByte(128);
        return output.ToArray();
    }

    /// <summary>
    /// LZW codes that each add one more space to the previous run (the table entry not yet defined), then repeat the
    /// longest run; the text as literal codes, then end of data. Code widths follow the decoder (early change).
    /// </summary>
    private static byte[] Lzw(long padding)
    {
        var codes = new List<int> { ' ' };
        long written = 1;
        for (var code = 258; written < padding; code = Math.Min(code + 1, 4095))
        {
            codes.Add(code);
            written += code - 256;
        }

        codes.AddRange(Text.Select(c => (int)c));
        codes.Add(257);

        var output = new MemoryStream();
        long bits = 0;
        var pending = 0;
        var tableSize = 258;
        var width = 9;
        foreach (var code in codes)
        {
            bits = (bits << width) | (uint)code;
            pending += width;
            while (pending >= 8)
            {
                output.WriteByte((byte)(bits >> (pending - 8)));
                pending -= 8;
            }

            bits &= (1L << pending) - 1;
            tableSize += code == codes[0] ? 0 : 1;
            width = tableSize >= 2047 ? 12 : tableSize >= 1023 ? 11 : tableSize >= 511 ? 10 : 9;
        }

        if (pending > 0)
        {
            output.WriteByte((byte)(bits << (8 - pending)));
        }

        return output.ToArray();
    }

    private static byte[] Pdf(string filter, byte[] content)
    {
        var pdf = new MemoryStream();
        var offsets = new List<long>();
        void Write(string text) => pdf.Write(Encoding.ASCII.GetBytes(text));
        void Object(string body)
        {
            offsets.Add(pdf.Position);
            Write($"{offsets.Count} 0 obj {body} endobj\n");
        }

        Write("%PDF-1.7\n");
        Object("<< /Type /Catalog /Pages 2 0 R >>");
        Object("<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
        Object("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R "
            + "/Resources << /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> >> >>");
        offsets.Add(pdf.Position);
        Write($"4 0 obj << /Length {content.Length} {filter} >>\nstream\n");
        pdf.Write(content);
        Write("\nendstream\nendobj\n");
        var xref = pdf.Position;
        Write($"xref\n0 {offsets.Count + 1}\n0000000000 65535 f \n");
        foreach (var offset in offsets)
        {
            Write($"{offset:D10} 00000 n \n");
        }

        Write($"trailer << /Size {offsets.Count + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n");
        return pdf.ToArray();
    }

    [Theory]
    [InlineData("flate", 32L << 20)] // 32 KB that inflate to 32 MB
    [InlineData("lzw", 16L << 20)] // 9 KB of codes: 16 MB of output and as much again in the code table
    [InlineData("runLength", 16L << 20)]
    [InlineData("predictor", 50_000_000L)] // two rows of 50 MB allocated for a 100-byte stream
    public async Task APdfThatDecodesPastTheBudgetIsUnreadableWithoutBeingDecoded(string filter, long size)
    {
        var extractor = new TextExtractor(new CountingOcr(), NullLogger<TextExtractor>.Instance);

        var small = await extractor.ExtractAsync(PdfWithContent(filter, 1000), "application/pdf", CancellationToken.None);
        var bomb = PdfWithContent(filter, size);
        var allocated = GC.GetAllocatedBytesForCurrentThread();
        var large = await extractor.ExtractAsync(bomb, "application/pdf", CancellationToken.None);
        allocated = GC.GetAllocatedBytesForCurrentThread() - allocated;

        Assert.Equal("Ion", small.Text);
        Assert.Equal(ExtractedText.UnreadablePdf, large);
        Assert.True(allocated < 8 << 20, $"{allocated} bytes allocated");
    }

    [Fact]
    public void FiltersThatCannotBeMeasuredBeforeDecodingAreRefused()
    {
        var budget = new PdfDecodeBudget(TextExtractor.MaxPdfDecodedBytes);
        var parameters = new DictionaryToken(new Dictionary<NameToken, IToken>());
        var hex = budget.GetNamedFilters([NameToken.Create("ASCIIHexDecode")])[0];
        var image = budget.GetNamedFilters([NameToken.Create("CCITTFaxDecode")])[0];

        Assert.Equal("Ion"u8.ToArray(), hex.Decode(Encoding.ASCII.GetBytes("496F6E>"), parameters, budget, 0).ToArray());
        Assert.False(budget.Exceeded);
        // Reading text never decodes an image, and an image's size is only known once it is decoded.
        Assert.Throws<PdfTooLargeException>(() => image.Decode(new byte[4], parameters, budget, 0));
        Assert.True(budget.Exceeded);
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
