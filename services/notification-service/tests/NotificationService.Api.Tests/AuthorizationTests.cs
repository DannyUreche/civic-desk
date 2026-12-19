using System.Net;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using NotificationService.Api.Tests.Infrastructure;

namespace NotificationService.Api.Tests;

/// <summary>Deny by default: only health and /api/public answer without a token, and an expired token stops quickly.</summary>
[Collection(NotificationServiceFixtureGroup.Name)]
public sealed class AuthorizationTests(NotificationServiceFactory factory)
{
    [Fact]
    public void OnlyThePublicEndpointsAllowAnonymousCalls()
    {
        var endpoints = factory.Services.GetRequiredService<EndpointDataSource>().Endpoints.OfType<RouteEndpoint>().ToList();
        Assert.NotEmpty(endpoints);
        Assert.All(endpoints, endpoint =>
        {
            var path = "/" + endpoint.RoutePattern.RawText?.TrimStart('/');
            var isPublic = path == "/health" || path.StartsWith("/api/public/", StringComparison.Ordinal);
            var anonymous = endpoint.Metadata.GetMetadata<IAllowAnonymous>() is not null;
            Assert.True(isPublic == anonymous, $"{path}: public {isPublic}, anonymous {anonymous}");
        });
    }

    [Fact]
    public async Task APathWithoutItsOwnRuleNeedsASignedInUser()
    {
        using var client = factory.CreateClient();

        using var response = await client.GetAsync(new Uri("/api/not-mapped", UriKind.Relative));

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public void AnExpiredTokenIsHonouredForOneMinuteAtMost()
    {
        var options = factory.Services.GetRequiredService<IOptionsMonitor<JwtBearerOptions>>()
            .Get(JwtBearerDefaults.AuthenticationScheme);

        Assert.Equal(TimeSpan.FromMinutes(1), options.TokenValidationParameters.ClockSkew);
    }
}
