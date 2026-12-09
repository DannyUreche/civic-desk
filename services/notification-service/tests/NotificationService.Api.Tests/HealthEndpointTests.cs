using System.Net;
using NotificationService.Api.Tests.Infrastructure;

namespace NotificationService.Api.Tests;

[Collection(NotificationServiceFixtureGroup.Name)]
public sealed class HealthEndpointTests(NotificationServiceFactory factory)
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
