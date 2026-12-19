using System.Buffers.Binary;

namespace DocumentService.Api.PreCheck;

/// <summary>
/// Width and height read from a PNG or JPEG header, without decoding. A file of a few hundred kilobytes can
/// declare an image of gigabytes, and the OCR library allocates the whole bitmap before reading a pixel: the
/// size is checked first.
/// </summary>
public static class ImageSize
{
    /// <summary>A 16 MP phone photo or an A4 page scanned at 400 dpi fit; 32-bit pixels take 80 MB at most.</summary>
    public const long MaxPixels = 20_000_000;

    public const int MaxSide = 16_384;

    /// <summary>Dimensions from the header, or null when the header cannot be read.</summary>
    public static (int Width, int Height)? Read(ReadOnlySpan<byte> content, string contentType) =>
        contentType switch
        {
            "image/png" => ReadPng(content),
            "image/jpeg" => ReadJpeg(content),
            _ => null,
        };

    /// <summary>True when the header can be read and the image is small enough to decode.</summary>
    public static bool IsWithinLimits(ReadOnlySpan<byte> content, string contentType) =>
        Read(content, contentType) is { } size
        && size.Width is > 0 and <= MaxSide
        && size.Height is > 0 and <= MaxSide
        && (long)size.Width * size.Height <= MaxPixels;

    private static (int, int)? ReadPng(ReadOnlySpan<byte> content)
    {
        // Signature (8 bytes), then the IHDR chunk, which must come first: length (4), "IHDR" (4),
        // width (4), height (4), big-endian.
        if (content.Length < 24 || !content.Slice(12, 4).SequenceEqual("IHDR"u8))
        {
            return null;
        }

        var width = BinaryPrimitives.ReadUInt32BigEndian(content.Slice(16, 4));
        var height = BinaryPrimitives.ReadUInt32BigEndian(content.Slice(20, 4));
        return width > int.MaxValue || height > int.MaxValue ? null : ((int)width, (int)height);
    }

    private static (int, int)? ReadJpeg(ReadOnlySpan<byte> content)
    {
        // Segments after the start-of-image marker, up to the first frame header (SOFn).
        var i = 2;
        while (i + 4 <= content.Length)
        {
            if (content[i] != 0xFF)
            {
                return null;
            }

            var marker = content[i + 1];
            if (marker == 0xFF)
            {
                i++; // fill byte
                continue;
            }

            i += 2;
            if (marker is 0x01 or 0xD8 or (>= 0xD0 and <= 0xD7))
            {
                continue; // markers without a length
            }

            if (marker is 0xD9 or 0xDA)
            {
                return null; // end of image or image data before any frame header
            }

            var length = BinaryPrimitives.ReadUInt16BigEndian(content.Slice(i, 2));
            if (length < 2)
            {
                return null;
            }

            // SOF0-SOF15 except DHT (C4), JPG (C8) and DAC (CC): length (2), precision (1), height (2), width (2).
            if (marker is >= 0xC0 and <= 0xCF and not 0xC4 and not 0xC8 and not 0xCC)
            {
                return i + 7 > content.Length
                    ? null
                    : (BinaryPrimitives.ReadUInt16BigEndian(content.Slice(i + 5, 2)),
                        BinaryPrimitives.ReadUInt16BigEndian(content.Slice(i + 3, 2)));
            }

            i += length;
        }

        return null;
    }
}
