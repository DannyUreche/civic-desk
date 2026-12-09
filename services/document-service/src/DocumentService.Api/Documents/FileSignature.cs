namespace DocumentService.Api.Documents;

/// <summary>
/// Detects the real file type from its first bytes ("magic numbers"). The Content-Type header
/// and the file extension come from the client and can lie (e.g. an .exe renamed to .pdf).
/// </summary>
public static class FileSignature
{
    private static readonly byte[] Pdf = "%PDF-"u8.ToArray();
    private static readonly byte[] Jpeg = [0xFF, 0xD8, 0xFF];
    private static readonly byte[] Png = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A];

    /// <summary>Number of bytes needed to recognise every supported type.</summary>
    public const int HeaderLength = 8;

    public static string? Detect(ReadOnlySpan<byte> header)
    {
        if (header.StartsWith(Pdf))
        {
            return "application/pdf";
        }

        if (header.StartsWith(Jpeg))
        {
            return "image/jpeg";
        }

        if (header.StartsWith(Png))
        {
            return "image/png";
        }

        return null;
    }
}
