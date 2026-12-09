using DocumentService.Api.PreCheck;

namespace DocumentService.Api.Tests;

public sealed class ClassifierTests
{
    private readonly HeuristicClassifier _classifier = new();

    [Theory]
    [InlineData("ROMANIA CARTE DE IDENTITATE CNP ############# Valabilitate ##.##.####", "ID_CARD")]
    [InlineData("EXTRAS DE CARTE FUNCIARA PENTRU INFORMARE Oficiul de Cadastru Suceava", "LAND_BOOK_EXTRACT")]
    [InlineData("CONTRACT DE VÂNZARE-CUMPĂRARE încheiat între vânzător și cumpărător, autentificat de notar", "PROPERTY_DEED")]
    [InlineData("PLAN DE SITUAȚIE scara 1:500 sistem Stereo 70", "SITE_PLAN")]
    [InlineData("Factura fiscala pentru servicii de telefonie mobila luna noiembrie", "OTHER")]
    public async Task RecognizesTheDocumentFromKeywords(string text, string expected)
    {
        var result = await _classifier.ClassifyAsync(new ClassificationRequest(text, false, "ID_CARD"), CancellationToken.None);

        Assert.Equal(expected, result.DocumentType);
        Assert.Equal(HeuristicClassifier.Name, result.Classifier);
    }

    [Fact]
    public async Task AnImageWithoutTextIsAPhotoButAPdfWithoutTextIsUnreadable()
    {
        var photo = await _classifier.ClassifyAsync(new ClassificationRequest("", true, "PHOTO"), CancellationToken.None);
        var pdf = await _classifier.ClassifyAsync(new ClassificationRequest(" ", false, "ID_CARD"), CancellationToken.None);

        Assert.Equal("PHOTO", photo.DocumentType);
        Assert.Contains("UNREADABLE", pdf.Issues);
    }
}

public sealed class ClaudeClassifierTests
{
    [Fact]
    public async Task FallsBackToTheHeuristicWhenTheApiIsUnreachable()
    {
        // Nothing listens on port 9: the call fails fast, as it would during an outage.
        var client = new Anthropic.AnthropicClient { ApiKey = "test", BaseUrl = "http://127.0.0.1:9", MaxRetries = 0 };
        var classifier = new ClaudeClassifier(
            client,
            Microsoft.Extensions.Options.Options.Create(new DocumentService.Api.Configuration.PreCheckOptions()),
            new HeuristicClassifier(),
            Microsoft.Extensions.Logging.Abstractions.NullLogger<ClaudeClassifier>.Instance);

        var result = await classifier.ClassifyAsync(
            new ClassificationRequest("ROMANIA CARTE DE IDENTITATE CNP #############", false, "ID_CARD"), CancellationToken.None);

        Assert.Equal("ID_CARD", result.DocumentType);
        Assert.Equal(HeuristicClassifier.Name, result.Classifier);
    }
}
