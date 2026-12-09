using System.Net;
using DocumentService.Api.Tests.Infrastructure;

namespace DocumentService.Api.Tests;

[Collection(DocumentServiceFixtureGroup.Name)]
public sealed class HealthEndpointTests(DocumentServiceFactory factory)
{
    [Fact]
    public async Task HealthReturnsHealthy()
    {
        using var client = factory.CreateClient();

        var response = await client.GetAsync(new Uri("/health", UriKind.Relative));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("Healthy", await response.Content.ReadAsStringAsync());
    }
}
