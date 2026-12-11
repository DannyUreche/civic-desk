using System.Security.Claims;
using System.Text.Encodings.Web;
using Microsoft.AspNetCore.Authentication;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace DocumentService.Api.Tests.Infrastructure;

/// <summary>
/// Authenticates requests from headers instead of a Keycloak JWT. Produces the same claims
/// the real JwtBearer setup produces (sub + role claims), so authorization code is exercised for real.
/// </summary>
public sealed class TestAuthHandler(
    IOptionsMonitor<AuthenticationSchemeOptions> options, ILoggerFactory logger, UrlEncoder encoder)
    : AuthenticationHandler<AuthenticationSchemeOptions>(options, logger, encoder)
{
    public const string SchemeName = "Test";
    public const string UserHeader = "X-Test-User";
    public const string RolesHeader = "X-Test-Roles";
    public const string NameHeader = "X-Test-Name";

    protected override Task<AuthenticateResult> HandleAuthenticateAsync()
    {
        if (!Request.Headers.TryGetValue(UserHeader, out var user) || string.IsNullOrEmpty(user))
        {
            return Task.FromResult(AuthenticateResult.NoResult());
        }

        var claims = new List<Claim> { new("sub", user.ToString()) };
        var roles = Request.Headers[RolesHeader].ToString()
            .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        claims.AddRange(roles.Select(r => new Claim(ClaimTypes.Role, r)));
        if (Request.Headers.TryGetValue(NameHeader, out var name) && !string.IsNullOrEmpty(name))
        {
            claims.Add(new Claim("name", name.ToString()));
        }

        var identity = new ClaimsIdentity(claims, SchemeName);

        // Like JwtBearer's SaveToken: the "token" is the user id, which FakeCaseServiceClient checks.
        var properties = new AuthenticationProperties();
        properties.StoreTokens([new AuthenticationToken { Name = "access_token", Value = user.ToString() }]);

        var ticket = new AuthenticationTicket(new ClaimsPrincipal(identity), properties, SchemeName);
        return Task.FromResult(AuthenticateResult.Success(ticket));
    }
}
