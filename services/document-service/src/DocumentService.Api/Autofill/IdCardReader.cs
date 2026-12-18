using System.Globalization;
using System.Text.RegularExpressions;
using DocumentService.Api.PreCheck;

namespace DocumentService.Api.Autofill;

/// <summary>What could be read from an identity card. Every field may be missing: the citizen checks and completes.</summary>
public sealed record IdCardData(
    string? LastName,
    string? FirstName,
    string? Cnp,
    DateOnly? BirthDate,
    string? Address,
    DateOnly? ExpiresOn,
    bool Expired);

/// <summary>
/// Reads a Romanian identity card's text (OCR or PDF text layer) for form auto-fill (ADR 0027). Labels are looked up
/// in Romanian, English and French ("Nume / Nom / Last name"); the CNP is accepted only with a valid checksum, and
/// the birth date comes from the CNP itself.
/// </summary>
public static partial class IdCardReader
{
    [GeneratedRegex(@"^\s*(?:NUME|NOM|LAST\s*NAME|SURNAME)(?:\s*/\s*(?:NOM|LAST\s*NAME|SURNAME))*\s*[:.]?\s*(.+)$")]
    private static partial Regex LastNameLine();

    [GeneratedRegex(@"^\s*(?:PRENUME|PRENOM|FIRST\s*NAME|GIVEN\s*NAMES?)(?:\s*/\s*(?:PRENOM|FIRST\s*NAME|GIVEN\s*NAMES?))*\s*[:.]?\s*(.+)$")]
    private static partial Regex FirstNameLine();

    [GeneratedRegex(@"^\s*(?:DOMICILIU|ADRESSE|ADDRESS|ADRESA)(?:\s*/\s*(?:ADRESSE|ADDRESS))*\s*[:.]?\s*(.+)$")]
    private static partial Regex AddressLine();

    public static IdCardData Read(string text, DateOnly today)
    {
        string? lastName = null, firstName = null, address = null;
        foreach (var raw in text.Split('\n'))
        {
            var line = raw.Trim();
            var upper = FieldExtractor.Normalize(line);
            // The label is matched on the normalized line; the value is cut from the original to keep diacritics.
            lastName ??= Value(LastNameLine().Match(upper), line, name: true);
            firstName ??= Value(FirstNameLine().Match(upper), line, name: true);
            address ??= Value(AddressLine().Match(upper), line, name: false);
        }

        var cnp = FieldExtractor.Numbers(text).FirstOrDefault(n => n.Length == 13 && FieldExtractor.IsValidCnp(n));
        var expiresOn = FieldExtractor.ExpiryDate(text, markedOnly: true);
        return new IdCardData(lastName, firstName, cnp, cnp is null ? null : BirthDate(cnp), address, expiresOn,
            expiresOn is { } e && e < today);
    }

    private static string? Value(Match match, string original, bool name)
    {
        if (!match.Success)
        {
            return null;
        }

        var start = original.Length - match.Groups[1].Length;
        var value = (start >= 0 ? original[start..] : match.Groups[1].Value).Trim().TrimEnd('.', ',');
        if (value.Length is 0 or > 120)
        {
            return null;
        }

        // Names keep their letters only, in title case ("POPESCU" -> "Popescu"); OCR noise like "|" goes away.
        return name ? TitleCase(new string(value.Where(c => char.IsLetter(c) || c is ' ' or '-').ToArray()).Trim()) : value;
    }

    private static string? TitleCase(string value) =>
        value.Length == 0 ? null : CultureInfo.GetCultureInfo("ro-RO").TextInfo.ToTitleCase(value.ToLower(CultureInfo.GetCultureInfo("ro-RO")));

    /// <summary>The CNP's first digit gives the century (1/2: 1900s, 5/6: 2000s, 3/4: 1800s), then YYMMDD.</summary>
    public static DateOnly? BirthDate(string cnp)
    {
        var century = cnp[0] switch
        {
            '1' or '2' or '7' or '8' => 1900,
            '3' or '4' => 1800,
            '5' or '6' => 2000,
            _ => 0,
        };
        if (century == 0)
        {
            return null;
        }

        var year = century + int.Parse(cnp.AsSpan(1, 2), CultureInfo.InvariantCulture);
        var month = int.Parse(cnp.AsSpan(3, 2), CultureInfo.InvariantCulture);
        var day = int.Parse(cnp.AsSpan(5, 2), CultureInfo.InvariantCulture);
        return month is >= 1 and <= 12 && day >= 1 && day <= DateTime.DaysInMonth(year, month)
            ? new DateOnly(year, month, day)
            : null;
    }
}
