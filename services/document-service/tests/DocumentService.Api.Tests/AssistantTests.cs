using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using DocumentService.Api.Assistant;
using DocumentService.Api.Cases;
using DocumentService.Api.Tests.Infrastructure;

namespace DocumentService.Api.Tests;

public static class SampleCatalog
{
    private static RequiredDocumentRule Doc(string code, string ro, string en) =>
        new(code, new LocalizedText(ro, en), true, ["application/pdf"], 10);

    public static readonly IReadOnlyList<CatalogService> Services =
    [
        new("TAX_CERTIFICATE", new("Certificat de atestare fiscală", "Tax certificate"),
            new("Atestă că nu aveți datorii la bugetul local. Necesar la notar sau bancă.",
                "Certifies that you have no debts to the local budget. Needed for notaries or banks."),
            "TAX", 2, 0m, false, [Doc("ID_CARD", "Act de identitate", "Identity document")]),
        new("URBANISM_CERTIFICATE", new("Certificat de urbanism", "Urban planning certificate"),
            new("Necesar înainte de a construi sau de a vinde un teren.", "Needed before building on or selling land."),
            "URBANISM", 30, 50m, true,
            [Doc("PROPERTY_DEED", "Act de proprietate", "Property deed"), Doc("SITE_PLAN", "Plan de situație", "Site plan")]),
        new("PUBLIC_ISSUE_REPORT", new("Sesizare problemă în oraș", "Report a problem in town"),
            new("Gropi în carosabil, iluminat stricat, gunoi.", "Potholes, broken street lights, rubbish."),
            "PUBLIC_WORKS", 10, 0m, false, []),
    ];
}

public sealed class KeywordAssistantTests
{
    private static async Task<IReadOnlyList<string>> Ask(string question) =>
        (await new KeywordAssistant().AnswerAsync(question, "ro", SampleCatalog.Services, CancellationToken.None)).Services;

    [Theory]
    [InlineData("Vreau să construiesc o casă, ce act îmi trebuie?", "URBANISM_CERTIFICATE")]
    [InlineData("am nevoie de certificat fiscal pentru notar", "TAX_CERTIFICATE")]
    [InlineData("E o groapă mare pe strada mea", "PUBLIC_ISSUE_REPORT")]
    [InlineData("How do I report a broken street light?", "PUBLIC_ISSUE_REPORT")]
    [InlineData("Sunt datornic la taxe locale?", "TAX_CERTIFICATE")]
    public async Task SuggestsTheMatchingServiceFirst(string question, string expected) =>
        Assert.Equal(expected, (await Ask(question))[0]);

    [Fact]
    public async Task SuggestsNothingForAnUnrelatedQuestion() =>
        Assert.Empty(await Ask("Care este capitala Franței?"));

    [Fact]
    public void StemsIgnoreDiacriticsAndEndings() =>
        Assert.Equal(KeywordAssistant.Stems("taxă").Single(), KeywordAssistant.Stems("taxe").Single());
}

public sealed class ClaudeAssistantTests
{
    [Fact]
    public async Task FallsBackToTheKeywordRulesWhenTheApiIsUnreachable()
    {
        // Nothing listens on port 9: the call fails fast, as it would during an outage.
        var client = new Anthropic.AnthropicClient { ApiKey = "test", BaseUrl = "http://127.0.0.1:9", MaxRetries = 0 };
        var assistant = new ClaudeAssistant(
            client,
            Microsoft.Extensions.Options.Options.Create(new DocumentService.Api.Configuration.PreCheckOptions()),
            new KeywordAssistant(),
            Microsoft.Extensions.Logging.Abstractions.NullLogger<ClaudeAssistant>.Instance);

        var reply = await assistant.AnswerAsync("certificat de urbanism", "ro", SampleCatalog.Services, CancellationToken.None);

        Assert.Equal(AssistantReply.RulesSource, reply.Source);
        Assert.Equal("URBANISM_CERTIFICATE", reply.Services[0]);
    }

    [Fact]
    public async Task FallsBackToTheKeywordRulesWhenTheApiTimesOut()
    {
        // The port accepts connections and never answers: the SDK's timeout ends the call, not the caller.
        var hanging = new System.Net.Sockets.TcpListener(System.Net.IPAddress.Loopback, 0);
        hanging.Start();
        try
        {
            var port = ((System.Net.IPEndPoint)hanging.LocalEndpoint).Port;
            var client = new Anthropic.AnthropicClient
            {
                ApiKey = "test",
                BaseUrl = $"http://127.0.0.1:{port}",
                MaxRetries = 0,
                Timeout = TimeSpan.FromMilliseconds(300),
            };
            var assistant = new ClaudeAssistant(
                client,
                Microsoft.Extensions.Options.Options.Create(new DocumentService.Api.Configuration.PreCheckOptions()),
                new KeywordAssistant(),
                Microsoft.Extensions.Logging.Abstractions.NullLogger<ClaudeAssistant>.Instance);

            var reply = await assistant.AnswerAsync("certificat de urbanism", "ro", SampleCatalog.Services, CancellationToken.None);

            Assert.Equal(AssistantReply.RulesSource, reply.Source);
        }
        finally
        {
            hanging.Stop();
        }
    }

    [Fact]
    public void PromptHoldsTheCatalogInTheAnswerLanguage()
    {
        var prompt = ClaudeAssistant.SystemPrompt("en", SampleCatalog.Services);

        Assert.Contains("code: URBANISM_CERTIFICATE", prompt, StringComparison.Ordinal);
        Assert.Contains("fee: 50 lei, paid online", prompt, StringComparison.Ordinal);
        Assert.Contains("Property deed (required)", prompt, StringComparison.Ordinal);
        Assert.Contains("Answer in English", prompt, StringComparison.Ordinal);
    }
}

[Collection(DocumentServiceFixtureGroup.Name)]
public sealed class AssistantApiTests(DocumentServiceFactory factory)
{
    [Fact]
    public async Task AnswersAnonymousVisitorsFromTheCatalog()
    {
        factory.Cases.Catalog = SampleCatalog.Services;
        using var client = factory.CreateClient();

        using var response = await client.PostAsJsonAsync(
            new Uri("/api/public/assistant", UriKind.Relative), new AssistantQuestion("certificat de urbanism pentru o casă", "ro"));

        response.EnsureSuccessStatusCode();
        var reply = await response.Content.ReadFromJsonAsync<AssistantReply>();
        Assert.Equal("URBANISM_CERTIFICATE", reply!.Services[0]);
        Assert.Equal(AssistantReply.RulesSource, reply.Source);
        Assert.Null(reply.Answer);
    }

    [Theory]
    [InlineData("   ", "REQUIRED")]
    [InlineData(null, "REQUIRED")]
    public async Task RejectsAnEmptyQuestion(string? question, string code) =>
        await AssertInvalid(question, code);

    [Fact]
    public async Task RejectsAQuestionThatIsTooLong() =>
        await AssertInvalid(new string('a', AssistantEndpoints.MaxQuestionLength + 1), "TOO_LONG");

    private async Task AssertInvalid(string? question, string code)
    {
        using var client = factory.CreateClient();
        using var response = await client.PostAsJsonAsync(
            new Uri("/api/public/assistant", UriKind.Relative), new AssistantQuestion(question, "en"));

        Assert.Equal(HttpStatusCode.UnprocessableEntity, response.StatusCode);
        using var problem = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        Assert.Equal(code, problem.RootElement.GetProperty("errors")[0].GetProperty("code").GetString());
    }
}
