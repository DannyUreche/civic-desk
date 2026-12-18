using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using DocumentService.Api.Autofill;
using DocumentService.Api.Tests.Infrastructure;

namespace DocumentService.Api.Tests;

/// <summary>Form auto-fill from an identity card (ADR 0027).</summary>
public sealed class IdCardReaderTests
{
    private static readonly DateOnly Today = new(2026, 12, 18);

    // What Tesseract reads from Fixtures/fictional-id-card.png.
    private const string Card = """
        ROMANIA
        CARTE DE IDENTITATE / IDENTITY CARD
        Nume / Last name: POPESCU
        Prenume / First name: ION
        CNP 1960101330019
        Domiciliu: Str. Marasti 5, Suceava
        Valabilitate: 12.05.2021 - 12.05.2031
        """;

    [Fact]
    public void ReadsTheLabelledFieldsAndTheBirthDateFromTheCnp()
    {
        var data = IdCardReader.Read(Card, Today);

        Assert.Equal("Popescu", data.LastName);
        Assert.Equal("Ion", data.FirstName);
        Assert.Equal("1960101330019", data.Cnp);
        Assert.Equal(new DateOnly(1996, 1, 1), data.BirthDate);
        Assert.Equal("Str. Marasti 5, Suceava", data.Address);
        Assert.Equal(new DateOnly(2031, 5, 12), data.ExpiresOn);
        Assert.False(data.Expired);
    }

    [Fact]
    public void KeepsDiacriticsAndIgnoresAnInvalidCnp()
    {
        var data = IdCardReader.Read("Nume/Nom/Last name: ȘTEFĂNESCU\nPrenume/Prénom/First name: ANA-MARIA\nCNP 1960101330018\nValabil până la 01.01.2025", Today);

        Assert.Equal("Ștefănescu", data.LastName);
        Assert.Equal("Ana-Maria", data.FirstName);
        Assert.Null(data.Cnp);
        Assert.True(data.Expired);
    }

    [Theory]
    [InlineData("5020229123456", null)] // 2002 is not a leap year
    [InlineData("6040229000000", "2004-02-29")]
    [InlineData("2851231000000", "1985-12-31")]
    public void BirthDateFollowsTheCenturyDigit(string cnp, string? expected) =>
        Assert.Equal(expected is null ? null : DateOnly.Parse(expected, System.Globalization.CultureInfo.InvariantCulture), IdCardReader.BirthDate(cnp));
}

[Collection(DocumentServiceFixtureGroup.Name)]
public sealed class IdCardEndpointTests(DocumentServiceFactory factory)
{
    private static readonly byte[] Png = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0];

    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { Converters = { new JsonStringEnumConverter() } };

    [Fact]
    public async Task ReadsTheCardWithoutKeepingIt()
    {
        factory.Ocr.Text = "Nume / Last name: POPESCU\nPrenume / First name: ION\nCNP 1960101330019";
        using var citizen = factory.ClientFor("citizen-autofill", "CITIZEN");

        using var response = await citizen.PostAsync(new Uri("/api/documents/read-id", UriKind.Relative), Form(Png, "image/png"));

        response.EnsureSuccessStatusCode();
        var body = (await response.Content.ReadFromJsonAsync<IdCardReadResponse>(Json))!;
        Assert.Equal("Popescu", body.Data.LastName);
        Assert.Equal("1960101330019", body.Data.Cnp);
        var stored = await citizen.GetFromJsonAsync<JsonElement>(new Uri("/api/me/export", UriKind.Relative));
        Assert.Equal(0, stored.GetProperty("documents").GetArrayLength());
    }

    [Fact]
    public async Task RefusesFilesThatAreNotImagesOrPdf()
    {
        using var citizen = factory.ClientFor("citizen-autofill-2", "CITIZEN");

        using var response = await citizen.PostAsync(new Uri("/api/documents/read-id", UriKind.Relative), Form("hello"u8.ToArray(), "text/plain"));

        Assert.Equal(HttpStatusCode.UnprocessableEntity, response.StatusCode);
        Assert.Contains("UNSUPPORTED_FILE_TYPE", await response.Content.ReadAsStringAsync(), StringComparison.Ordinal);
    }

    [Fact]
    public async Task OnlyCitizensMayUseIt()
    {
        using var clerk = factory.ClientFor("clerk-autofill", "CLERK");

        using var response = await clerk.PostAsync(new Uri("/api/documents/read-id", UriKind.Relative), Form(Png, "image/png"));

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
    }

    private static MultipartFormDataContent Form(byte[] content, string type)
    {
        var file = new ByteArrayContent(content);
        file.Headers.ContentType = new MediaTypeHeaderValue(type);
        return new MultipartFormDataContent { { file, "file", "card" } };
    }
}
