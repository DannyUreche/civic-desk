using DocumentService.Api.Documents;

namespace DocumentService.Api.Tests;

public sealed class FileSignatureTests
{
    [Theory]
    [InlineData(new byte[] { 0x25, 0x50, 0x44, 0x46, 0x2D, 0x31, 0x2E, 0x37 }, "application/pdf")]
    [InlineData(new byte[] { 0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, 0x4A, 0x46 }, "image/jpeg")]
    [InlineData(new byte[] { 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A }, "image/png")]
    public void DetectsSupportedTypes(byte[] header, string expected)
    {
        Assert.Equal(expected, FileSignature.Detect(header));
    }

    [Theory]
    [InlineData(new byte[] { 0x4D, 0x5A, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00 })] // Windows .exe ("MZ")
    [InlineData(new byte[] { 0x50, 0x4B, 0x03, 0x04, 0x14, 0x00, 0x06, 0x00 })] // ZIP / .docx
    [InlineData(new byte[] { 0x3C, 0x73, 0x76, 0x67 })] // "<svg": may contain scripts
    [InlineData(new byte[] { })]
    public void RejectsEverythingElse(byte[] header)
    {
        Assert.Null(FileSignature.Detect(header));
    }

    [Theory]
    [InlineData("C:\\fakepath\\buletin.pdf", "application/pdf", "buletin.pdf")]
    [InlineData("../../etc/passwd", "application/pdf", "passwd.pdf")]
    [InlineData("poză<script>.png", "image/png", "pozăscript.png")]
    [InlineData("", "image/jpeg", "document.jpg")]
    [InlineData("invoice.exe", "application/pdf", "invoice.pdf")]
    public void SanitizesFileNames(string original, string contentType, string expected)
    {
        Assert.Equal(expected, DocumentEndpoints.SafeFileName(original, contentType));
    }
}
