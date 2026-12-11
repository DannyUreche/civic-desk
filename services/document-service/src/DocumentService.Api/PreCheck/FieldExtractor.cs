using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

namespace DocumentService.Api.PreCheck;

/// <summary>
/// Deterministic checks on extracted text: numbers (CNP, cadastral numbers), expiry dates, names.
/// No AI involved: these facts are compared, not guessed.
/// </summary>
public static partial class FieldExtractor
{
    [GeneratedRegex(@"\d[\d\s.\-/]{2,}\d")]
    private static partial Regex NumberRun();

    [GeneratedRegex(@"\b(\d{2})[.\-/](\d{2})[.\-/](\d{2,4})\b")]
    private static partial Regex Date();

    [GeneratedRegex(@"\d")]
    private static partial Regex Digit();

    private static readonly string[] ExpiryMarkers = ["VALABIL", "VALABILITATE", "VALID", "EXPIR"];

    private static readonly string[] IssueMarkers = ["ELIBERAT", "EMIS", "EMISA", "EMITERII", "ELIBERARII", "ISSUED", "DATA:"];

    /// <summary>Lines with these words hold a birth date, never the date a document was issued.</summary>
    private static readonly string[] BirthMarkers = ["NASTER", "NASCUT", "BIRTH", "BORN"];

    /// <summary>Digits only, so "123 456" in a scan and "123456" in a form compare equal.</summary>
    public static string Digits(string value) => new(value.Where(char.IsAsciiDigit).ToArray());

    /// <summary>Every run of 4+ digits in the text (spaces, dots and dashes inside a number are ignored).</summary>
    public static IReadOnlySet<string> Numbers(string text)
    {
        var numbers = new HashSet<string>(StringComparer.Ordinal);
        foreach (Match match in NumberRun().Matches(text))
        {
            var digits = Digits(match.Value);
            if (digits.Length >= 4)
            {
                numbers.Add(digits);
            }

            // A CNP can be glued to other digits by OCR; also keep each 13-digit window that is a valid CNP.
            for (var i = 0; digits.Length > 13 && i + 13 <= digits.Length; i++)
            {
                if (IsValidCnp(digits.Substring(i, 13)))
                {
                    numbers.Add(digits.Substring(i, 13));
                }
            }
        }

        return numbers;
    }

    /// <summary>Romanian personal numeric code: 13 digits, the last one a checksum.</summary>
    public static bool IsValidCnp(string cnp)
    {
        if (cnp.Length != 13 || !cnp.All(char.IsAsciiDigit) || cnp[0] == '0')
        {
            return false;
        }

        const string weights = "279146358279";
        var sum = 0;
        for (var i = 0; i < 12; i++)
        {
            sum += (cnp[i] - '0') * (weights[i] - '0');
        }

        var check = sum % 11 == 10 ? 1 : sum % 11;
        return check == cnp[12] - '0';
    }

    /// <summary>Keyed fingerprint (HMAC-SHA256) of a number: comparable, but not reversible without the key.</summary>
    public static string Fingerprint(string digits, string key) =>
        Convert.ToHexString(HMACSHA256.HashData(Encoding.UTF8.GetBytes(key), Encoding.UTF8.GetBytes(digits)));

    /// <summary>
    /// The expiry date of an identity document: a date on the same line as "valabil"/"valid", or the
    /// latest date in the text when the line is not recognized (unless <paramref name="markedOnly"/>:
    /// for documents that may have no expiry at all, any other date would be a false alarm).
    /// </summary>
    public static DateOnly? ExpiryDate(string text, bool markedOnly = false)
    {
        DateOnly? marked = null;
        DateOnly? latest = null;
        foreach (var line in text.Split('\n'))
        {
            var upper = Normalize(line);
            foreach (Match match in Date().Matches(line))
            {
                if (ParseDate(match) is not { } date)
                {
                    continue;
                }

                if (latest is null || date > latest)
                {
                    latest = date;
                }

                if (ExpiryMarkers.Any(upper.Contains) && (marked is null || date > marked))
                {
                    marked = date;
                }
            }
        }

        return markedOnly ? marked : marked ?? latest;
    }

    /// <summary>
    /// The date a document was issued: the latest date on a line with "eliberat"/"emis"/"data:", else the
    /// latest date that is not in the future. Birth dates are ignored.
    /// </summary>
    public static DateOnly? IssueDate(string text, DateOnly today)
    {
        DateOnly? marked = null;
        DateOnly? latest = null;
        foreach (var line in text.Split('\n'))
        {
            var upper = Normalize(line);
            if (BirthMarkers.Any(upper.Contains))
            {
                continue;
            }

            foreach (Match match in Date().Matches(line))
            {
                if (ParseDate(match) is not { } date || date > today)
                {
                    continue;
                }

                if (latest is null || date > latest)
                {
                    latest = date;
                }

                if (IssueMarkers.Any(upper.Contains) && (marked is null || date > marked))
                {
                    marked = date;
                }
            }
        }

        return marked ?? latest;
    }

    /// <summary>True when every part of the name appears in the text (case and diacritics ignored).</summary>
    public static bool ContainsName(string text, string fullName)
    {
        var haystack = Normalize(text);
        var parts = NameParts(fullName);
        return parts.Count > 0 && parts.All(haystack.Contains);
    }

    /// <summary>
    /// What may leave the service for classification: digits masked, the applicant's name removed.
    /// The document type is recognizable from the words; numbers and names are not needed for that.
    /// </summary>
    public static string Redact(string text, string? applicantName, int maxChars)
    {
        var redacted = Digit().Replace(text, "#");
        foreach (var part in NameParts(applicantName ?? ""))
        {
            // Case and diacritics are ignored: "Ștefan" in the scan matches "STEFAN" in the account.
            redacted = ReplaceIgnoringDiacritics(redacted, part);
        }

        return redacted.Length > maxChars ? redacted[..maxChars] : redacted;
    }

    /// <summary>Upper case without diacritics: "Ștefan" and "STEFAN" compare equal.</summary>
    public static string Normalize(string value)
    {
        var decomposed = value.Normalize(NormalizationForm.FormD);
        var builder = new StringBuilder(decomposed.Length);
        foreach (var c in decomposed)
        {
            if (CharUnicodeInfo.GetUnicodeCategory(c) != UnicodeCategory.NonSpacingMark)
            {
                builder.Append(char.ToUpperInvariant(c));
            }
        }

        return builder.ToString().Normalize(NormalizationForm.FormC);
    }

    private static List<string> NameParts(string fullName) =>
        Normalize(fullName).Split([' ', '-'], StringSplitOptions.RemoveEmptyEntries)
            .Where(p => p.Length >= 3)
            .ToList();

    private static string ReplaceIgnoringDiacritics(string text, string normalizedPart)
    {
        var normalized = Normalize(text);
        if (normalized.Length != text.Length)
        {
            return text; // positions would not line up; the case-insensitive replacement already ran
        }

        var builder = new StringBuilder(text.Length);
        var from = 0;
        var index = normalized.IndexOf(normalizedPart, StringComparison.Ordinal);
        while (index >= 0)
        {
            builder.Append(text, from, index - from).Append("[NAME]");
            from = index + normalizedPart.Length;
            index = normalized.IndexOf(normalizedPart, from, StringComparison.Ordinal);
        }

        return builder.Append(text, from, text.Length - from).ToString();
    }

    private static DateOnly? ParseDate(Match match)
    {
        var day = int.Parse(match.Groups[1].Value, CultureInfo.InvariantCulture);
        var month = int.Parse(match.Groups[2].Value, CultureInfo.InvariantCulture);
        var year = int.Parse(match.Groups[3].Value, CultureInfo.InvariantCulture);
        if (year < 100)
        {
            year += 2000;
        }

        return month is >= 1 and <= 12 && day >= 1 && day <= DateTime.DaysInMonth(year, month) && year is >= 1900 and <= 2200
            ? new DateOnly(year, month, day)
            : null;
    }
}
