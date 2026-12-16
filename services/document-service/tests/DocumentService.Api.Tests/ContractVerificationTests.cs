using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using DocumentService.Api.Tests.Infrastructure;

namespace DocumentService.Api.Tests;

/// <summary>Replays what case-service expects from document-service (contracts/, ADR 0022) against the real API.</summary>
[Collection(DocumentServiceFixtureGroup.Name)]
public sealed class ContractVerificationTests(DocumentServiceFactory factory)
{
    private static readonly Contract Contract = Contract.Load("case-service--document-service.json");

    private static readonly byte[] PngBytes = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x01];

    public static TheoryData<string> Interactions() => new(Contract.Interactions.Select(i => i.Id));

    [Theory]
    [MemberData(nameof(Interactions))]
    public async Task HonoursTheContract(string id)
    {
        var interaction = Contract[id];
        var values = await SetUp(interaction.State);

        using var request = new HttpRequestMessage(new HttpMethod(interaction.Request.Method), Contract.Fill(interaction.Request.Path, values));
        if (interaction.Request.Body is { } body)
        {
            request.Content = new StringContent(Contract.Fill(body.GetRawText(), values), Encoding.UTF8, "application/json");
        }

        using var client = interaction.Request.User is { } user ? factory.ClientFor(user, RolesOf(user)) : factory.CreateClient();
        using var response = await client.SendAsync(request);

        Assert.Equal(interaction.Response.Status, (int)response.StatusCode);
        if (interaction.Response.Body is { } example)
        {
            using var actual = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            Assert.Empty(Contract.Mismatches(example, actual.RootElement));
        }
    }

    /// <summary>Creates the data a provider state names and returns the values its placeholders stand for.</summary>
    private async Task<Dictionary<string, string>> SetUp(string state)
    {
        switch (state)
        {
            case "citizen.ion uploaded an ID_CARD to their draft case":
                var caseId = factory.Cases.NewCase("citizen.ion");
                var file = new ByteArrayContent(PngBytes);
                file.Headers.ContentType = new MediaTypeHeaderValue("image/png");
                using (var client = factory.ClientFor("citizen.ion", "CITIZEN"))
                using (var form = new MultipartFormDataContent
                {
                    { new StringContent(caseId.ToString()), "caseId" },
                    { new StringContent("ID_CARD"), "documentType" },
                    { file, "file", "id.png" },
                })
                {
                    var upload = await client.PostAsync(new Uri("/api/documents", UriKind.Relative), form);
                    upload.EnsureSuccessStatusCode();
                }

                return new() { ["caseId"] = caseId.ToString() };
            default:
                throw new ArgumentException($"Unknown provider state: {state}");
        }
    }

    /// <summary>The demo account's roles, as Keycloak puts them in its token.</summary>
    private static string[] RolesOf(string user) => user switch
    {
        "citizen.ion" or "citizen.maria" => ["CITIZEN"],
        _ => throw new ArgumentException($"Unknown contract user: {user}"),
    };
}
