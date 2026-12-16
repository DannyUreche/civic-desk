using System.Net;
using System.Text;
using DocumentService.Api.Cases;
using DocumentService.Api.Tests.Infrastructure;

namespace DocumentService.Api.Tests;

/// <summary>
/// The real <see cref="HttpCaseServiceClient"/> against a stub case-service that answers with the contract's
/// examples (contracts/, ADR 0022): checks the request the client sends and that it reads the response.
/// </summary>
public sealed class ContractConsumerTests
{
    private static readonly Contract Contract = Contract.Load("document-service--case-service.json");

    private readonly Guid _caseId = Guid.NewGuid();

    [Fact]
    public async Task OwnerReadsTheirCase()
    {
        var (client, stub) = ClientFor("own-case");

        var info = await client.GetOwnCaseAsync(_caseId, "token", CancellationToken.None);

        stub.AssertSentAsDescribed("token");
        Assert.NotNull(info);
        Assert.Equal("DRAFT", info.Status);
        Assert.Equal("TAX_CERTIFICATE", info.RequestTypeCode);
    }

    [Fact]
    public async Task SomeoneElsesCaseIsNull()
    {
        var (client, stub) = ClientFor("someone-elses-case");

        Assert.Null(await client.GetOwnCaseAsync(_caseId, "token", CancellationToken.None));
        stub.AssertSentAsDescribed("token");
    }

    [Fact]
    public async Task ReadsTheDocumentRules()
    {
        var (client, stub) = ClientFor("document-rules");

        var rules = await client.GetDocumentRulesAsync("TAX_CERTIFICATE", CancellationToken.None);

        stub.AssertSentAsDescribed(null);
        var rule = Assert.Single(rules);
        Assert.Equal("ID_CARD", rule.Code);
        Assert.Equal("Identity card", rule.Label.En);
        Assert.True(rule.Required);
        Assert.Contains("application/pdf", rule.AcceptedTypes);
        Assert.Equal(5, rule.MaxSizeMb);
    }

    [Fact]
    public async Task ReadsTheCatalog()
    {
        var (client, stub) = ClientFor("catalog");

        var catalog = await client.GetCatalogAsync(CancellationToken.None);

        stub.AssertSentAsDescribed(null);
        var service = Assert.Single(catalog);
        Assert.Equal("TAX_CERTIFICATE", service.Code);
        Assert.Equal("TAX", service.Department);
        Assert.Equal(5, service.SlaDays);
        Assert.Single(service.RequiredDocuments);
    }

    [Fact]
    public async Task ClerkReadsTheForm()
    {
        var (client, stub) = ClientFor("staff-case");

        var staffCase = await client.GetStaffCaseAsync(_caseId, "token", CancellationToken.None);

        stub.AssertSentAsDescribed("token");
        Assert.NotNull(staffCase);
        Assert.Equal("1960101330011", staffCase.FormData!["cnp"].GetString());
        Assert.NotNull(staffCase.SubmittedAt);
    }

    [Fact]
    public async Task ClerkOfAnotherDepartmentGetsNull()
    {
        var (client, stub) = ClientFor("staff-case-other-department");

        Assert.Null(await client.GetStaffCaseAsync(_caseId, "token", CancellationToken.None));
        Assert.False(await client.CanStaffReadCaseAsync(_caseId, "token", CancellationToken.None));
        stub.AssertSentAsDescribed("token");
    }

    [Fact]
    public void EveryInteractionHasAConsumerTest() =>
        Assert.Equal(
            ["catalog", "document-rules", "own-case", "someone-elses-case", "staff-case", "staff-case-other-department"],
            Contract.Interactions.Select(i => i.Id).Order());

    private (HttpCaseServiceClient Client, StubCaseService Stub) ClientFor(string id)
    {
        var stub = new StubCaseService(Contract[id], new Dictionary<string, string> { ["caseId"] = _caseId.ToString() });
        return (new HttpCaseServiceClient(new HttpClient(stub) { BaseAddress = new Uri("http://case-service") }), stub);
    }

    /// <summary>Answers every request with the interaction's example response and records the last request.</summary>
    private sealed class StubCaseService(Interaction interaction, IReadOnlyDictionary<string, string> values) : HttpMessageHandler
    {
        private HttpRequestMessage? _last;

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            _last = request;
            var response = new HttpResponseMessage((HttpStatusCode)interaction.Response.Status);
            if (interaction.Response.Body is { } body)
            {
                response.Content = new StringContent(Contract.Fill(body.GetRawText(), values), Encoding.UTF8, "application/json");
            }

            return Task.FromResult(response);
        }

        public void AssertSentAsDescribed(string? token)
        {
            Assert.NotNull(_last);
            Assert.Equal(interaction.Request.Method, _last.Method.Method);
            Assert.Equal(Contract.Fill(interaction.Request.Path, values), _last.RequestUri!.PathAndQuery);
            Assert.Equal(token, _last.Headers.Authorization?.Parameter);
        }
    }
}
