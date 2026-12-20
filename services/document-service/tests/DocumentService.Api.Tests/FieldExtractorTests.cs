using DocumentService.Api.PreCheck;

namespace DocumentService.Api.Tests;

public sealed class FieldExtractorTests
{
    private const string IdCardText = """
        ROMANIA
        CARTE DE IDENTITATE / IDENTITY CARD
        Nume / Last name: POPESCU
        Prenume / First name: ION
        CNP 1960101 330019
        Domiciliu: Str. Mărăști 5, Suceava
        Valabilitate: 12.05.2021 - 12.05.2031
        """;

    [Theory]
    [InlineData("1960101330019", true)]
    [InlineData("1960101330011", false)] // wrong checksum
    [InlineData("0960101330019", false)]
    [InlineData("196010133001", false)]
    public void ValidatesTheCnpChecksum(string cnp, bool valid) => Assert.Equal(valid, FieldExtractor.IsValidCnp(cnp));

    [Fact]
    public void FindsNumbersEvenWhenOcrSplitsThem()
    {
        var numbers = FieldExtractor.Numbers(IdCardText);

        Assert.Contains("1960101330019", numbers);
    }

    [Fact]
    public void FindsAValidCnpGluedToOtherDigits()
    {
        Assert.Contains("1960101330019", FieldExtractor.Numbers("ID 551960101330019"));
    }

    [Fact]
    public void ExpiryIsTheDateOnTheValidityLine()
    {
        Assert.Equal(new DateOnly(2031, 5, 12), FieldExtractor.ExpiryDate(IdCardText));
        Assert.Null(FieldExtractor.ExpiryDate("no dates here"));
    }

    [Fact]
    public void NameComparisonIgnoresCaseAndDiacritics()
    {
        Assert.True(FieldExtractor.ContainsName(IdCardText, "Ion Popescu"));
        Assert.True(FieldExtractor.ContainsName("Domiciliu: Str. Mărăști", "marasti"));
        Assert.False(FieldExtractor.ContainsName(IdCardText, "Maria Ionescu"));
    }

    [Fact]
    public void RedactionMasksDigitsAndTheApplicantsName()
    {
        var redacted = FieldExtractor.Redact(IdCardText, "Ion Popescu", 10_000);

        Assert.DoesNotContain("1960101", redacted, StringComparison.Ordinal);
        Assert.DoesNotContain("POPESCU", redacted, StringComparison.Ordinal);
        Assert.Contains("CNP ####### ######", redacted, StringComparison.Ordinal);
        Assert.Contains("Last name: [NAME]", redacted, StringComparison.Ordinal);
        Assert.Contains("CARTE DE IDENTITATE", redacted, StringComparison.Ordinal);
    }

    [Fact]
    public void RedactionRemovesTheNameWhenTheTextHasDecomposedDiacritics()
    {
        // PDF text layers can spell "ș" as "s" and a combining comma below: the folded text is then shorter.
        var text = "Domiciliu: Brașov\nNume: ȘTEFĂNESCU\nPrenume: Ion";

        var redacted = FieldExtractor.Redact(text, "Ion Ștefănescu", 10_000);

        Assert.Equal("Domiciliu: Brașov\nNume: [NAME]\nPrenume: [NAME]", redacted);
    }

    [Fact]
    public void TextWithABrokenSurrogateIsStillReadAndRedacted()
    {
        // A broken font map in a PDF can yield half a surrogate pair, which string.Normalize refuses.
        var text = "CARTE DE IDENTITATE \uD800 Nume: POPESCU valabil pana la 01.02.2031";

        Assert.Equal("CARTE DE IDENTITATE \uD800 Nume: [NAME] valabil pana la ##.##.####",
            FieldExtractor.Redact(text, "Ion Popescu", 10_000));
        Assert.True(FieldExtractor.ContainsName(text + " Ion", "Ion Popescu"));
        Assert.Equal(new DateOnly(2031, 2, 1), FieldExtractor.ExpiryDate(text));
    }

    [Fact]
    public void RedactionCutsLongTexts() => Assert.Equal(10, FieldExtractor.Redact(new string('a', 50), null, 10).Length);

    [Fact]
    public void FingerprintsDependOnTheKey()
    {
        Assert.Equal(FieldExtractor.Fingerprint("123456", "k1"), FieldExtractor.Fingerprint("123456", "k1"));
        Assert.NotEqual(FieldExtractor.Fingerprint("123456", "k1"), FieldExtractor.Fingerprint("123456", "k2"));
    }
}
