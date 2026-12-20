using System.Buffers;
using System.IO.Compression;
using System.Runtime.InteropServices;
using UglyToad.PdfPig.Filters;
using UglyToad.PdfPig.Tokens;
using UglyToad.PdfPig.Util;

namespace DocumentService.Api.PreCheck;

/// <summary>A PDF whose streams decode to more than <see cref="PdfDecodeBudget"/> allows.</summary>
public sealed class PdfTooLargeException(long budget) : Exception($"The PDF decodes to more than {budget} bytes.");

/// <summary>
/// The filters PdfPig decodes a document's streams with, within a byte budget for the whole document. PdfPig decodes
/// a stream whole and without a limit: a few kilobytes of Flate, LZW or run-length data can stand for gigabytes, and a
/// predictor allocates its rows from the /Columns it is given. Those filters first work out what they would produce
/// (inflating into a small buffer, or adding up lengths) and throw <see cref="PdfTooLargeException"/> once the total
/// passes the budget; only then does PdfPig's own filter decode. The ASCII filters, which shrink their input, are
/// counted afterwards; any other filter is refused. One instance per document.
/// </summary>
internal sealed class PdfDecodeBudget(long budget) : IFilterProvider
{
    private readonly IFilterProvider _filters = DefaultFilterProvider.Instance;
    private readonly long _budget = budget;

    public long Remaining { get; private set; } = budget;

    /// <summary>True once a stream was refused, even if PdfPig caught the exception and went on.</summary>
    public bool Exceeded { get; private set; }

    public IReadOnlyList<IFilter> GetFilters(DictionaryToken dictionary) => Budgeted(_filters.GetFilters(dictionary));

    public IReadOnlyList<IFilter> GetNamedFilters(IReadOnlyList<NameToken> names) => Budgeted(_filters.GetNamedFilters(names));

    public IReadOnlyList<IFilter> GetAllFilters() => Budgeted(_filters.GetAllFilters());

    private IFilter[] Budgeted(IReadOnlyList<IFilter> filters) => [.. filters.Select(filter => new BudgetedFilter(filter, this))];

    private void Spend(long bytes)
    {
        if (bytes > Remaining)
        {
            throw Refuse();
        }

        Remaining -= bytes;
    }

    private PdfTooLargeException Refuse()
    {
        Exceeded = true;
        Remaining = 0;
        return new PdfTooLargeException(_budget);
    }

    private sealed class BudgetedFilter(IFilter filter, PdfDecodeBudget budget) : IFilter
    {
        public bool IsSupported => filter.IsSupported;

        public Memory<byte> Decode(Memory<byte> input, DictionaryToken streamDictionary, IFilterProvider filterProvider, int filterIndex)
        {
            // The same parameters PdfPig's filters read.
            var parameters = DecodeParameterResolver.GetFilterParameters(streamDictionary, filterIndex);
            switch (filter)
            {
                case FlateFilter:
                    budget.Spend(DecodedSize.PredictorRows(parameters) + DecodedSize.Flate(input, budget.Remaining));
                    break;
                case LzwFilter:
                    var earlyChange = parameters.GetIntOrDefault(NameToken.EarlyChange, 1) == 1;
                    budget.Spend(DecodedSize.PredictorRows(parameters) + DecodedSize.Lzw(input.Span, earlyChange, budget.Remaining));
                    break;
                case RunLengthFilter:
                    budget.Spend(DecodedSize.RunLength(input.Span));
                    break;
                case AsciiHexDecodeFilter or Ascii85Filter:
                    // They shrink their input: counted afterwards.
                    var output = filter.Decode(input, streamDictionary, filterProvider, filterIndex);
                    budget.Spend(output.Length);
                    return output;
                default:
                    // Image filters (DCT, JPX, CCITT, JBIG2) and any other: their size is only known once decoded,
                    // and reading text never decodes an image.
                    throw budget.Refuse();
            }

            return filter.Decode(input, streamDictionary, filterProvider, filterIndex);
        }
    }
}

/// <summary>
/// What PdfPig's decoders (0.1.16) would allocate for a stream, worked out without allocating it. Each mirrors the
/// decoder it stands for; a change of PdfPig version must be checked against them (TextExtractionLimitsTests).
/// </summary>
internal static class DecodedSize
{
    /// <summary>A table entry of PdfPig's LZW decoder: a byte array and a dictionary slot, besides its bytes.</summary>
    private const int LzwEntryOverhead = 48;

    /// <summary>
    /// Inflated length, counted up to just past <paramref name="limit"/>. Like PdfPig: the 2-byte zlib header is
    /// skipped, and a corrupt stream ends the output where inflating fails.
    /// </summary>
    public static long Flate(Memory<byte> input, long limit)
    {
        if (input.Length <= 2)
        {
            return 0;
        }

        var data = MemoryMarshal.TryGetArray<byte>(input, out var segment) ? segment : new ArraySegment<byte>(input.ToArray());
        using var source = new MemoryStream(data.Array!, data.Offset + 2, data.Count - 2, writable: false);
        using var inflater = new DeflateStream(source, CompressionMode.Decompress);
        var buffer = ArrayPool<byte>.Shared.Rent(64 * 1024);
        long total = 0;
        try
        {
            int read;
            while (total <= limit && (read = inflater.Read(buffer, 0, buffer.Length)) > 0)
            {
                total += read;
            }
        }
        catch (InvalidDataException)
        {
            // PdfPig stops at the same byte and keeps the stream undecoded.
        }
        finally
        {
            ArrayPool<byte>.Shared.Return(buffer);
        }

        return total;
    }

    /// <summary>Decoded length: a length byte below 128 copies that many bytes plus one, above 128 repeats one byte.</summary>
    public static long RunLength(ReadOnlySpan<byte> input)
    {
        long total = 0;
        var index = 0;
        while (index < input.Length && input[index] != 128)
        {
            var length = input[index];
            if (length < 128)
            {
                total += length + 1;
                index += length + 2;
            }
            else
            {
                total += 257 - length;
                index += 2;
            }
        }

        return total;
    }

    /// <summary>
    /// Output plus table of PdfPig's LZW decoder, which never stops adding entries (only 4096 are reachable) and
    /// keeps each as its own array. Only the lengths are tracked, up to just past <paramref name="limit"/>.
    /// </summary>
    public static long Lzw(ReadOnlySpan<byte> input, bool earlyChange, long limit)
    {
        const int clearTable = 256, endOfData = 257, firstEntry = 258;
        Span<int> lengths = stackalloc int[4096];
        lengths[..256].Fill(1);
        var entries = firstEntry;
        var codeLength = 9;
        var previous = -1;
        var offset = earlyChange ? 0 : 1;
        long total = 0, position = 0, bits = input.Length * 8L;
        while (total <= limit && position + codeLength <= bits)
        {
            var code = 0;
            for (var i = 0; i < codeLength; i++, position++)
            {
                code = (code << 1) | ((input[(int)(position >> 3)] >> (7 - (int)(position & 7))) & 1);
            }

            if (code == endOfData)
            {
                break;
            }

            if (code == clearTable)
            {
                entries = firstEntry;
                previous = -1;
                codeLength = 9;
                continue;
            }

            int added;
            if (code < entries)
            {
                total += lengths[code];
                added = previous >= 0 ? lengths[previous] + 1 : 0;
            }
            else if (previous >= 0)
            {
                // The entry being defined: the previous sequence plus its own first byte.
                added = lengths[previous] + 1;
                total += added;
            }
            else
            {
                break; // PdfPig fails here: there is no previous sequence
            }

            if (added > 0)
            {
                if (entries < lengths.Length)
                {
                    lengths[entries] = added;
                }

                entries++;
                total += added + LzwEntryOverhead;
            }

            previous = code;
            codeLength = entries >= 2047 + offset ? 12 : entries >= 1023 + offset ? 11 : entries >= 511 + offset ? 10 : 9;
        }

        return total;
    }

    /// <summary>
    /// A predictor allocates two rows of /Columns × /Colors × /BitsPerComponent bits, whatever the input, and pads
    /// the last row of the output to a full row. The row length is computed as PdfPig does, in wrapping int
    /// arithmetic, so the charge is what it allocates (a negative length fails before allocating).
    /// </summary>
    public static long PredictorRows(DictionaryToken parameters)
    {
        if (parameters.GetIntOrDefault(NameToken.Predictor, -1) <= 1)
        {
            return 0;
        }

        var colors = Math.Min(parameters.GetIntOrDefault(NameToken.Colors, 1), 32);
        var bitsPerComponent = parameters.GetIntOrDefault(NameToken.BitsPerComponent, 8);
        var columns = parameters.GetIntOrDefault(NameToken.Columns, 1);
        var rowLength = unchecked((columns * (colors * bitsPerComponent) + 7) / 8);
        return 3L * Math.Max(0, rowLength);
    }
}
