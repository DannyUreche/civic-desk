using System.Security.Claims;
using System.Text.Encodings.Web;
using Microsoft.AspNetCore.Authentication;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace NotificationService.Api.Tests.Infrastructure;

/// <summary>
/// Authenticates requests from headers instead of a Keycloak JWT, producing the claims the real
/// JwtBearer setup produces: sub, one role claim per realm role, one "departments" claim per department.
/// </summary>
public sealed class TestAuthHandler(
    IOptionsMonitor<AuthenticationSchemeOptions> options, ILoggerFactory logger, UrlEncoder encoder)
    : AuthenticationHandler<AuthenticationSchemeOptions>(options, logger, encoder)
{
    public const string SchemeName = "Test";
    public const string UserHeader = "X-Test-User";
    public const string RolesHeader = "X-Test-Roles";
    public const string DepartmentsHeader = "X-Test-Departments";
    /// <summary>Optional "exp" claim (Unix seconds), as a Keycloak token carries.</summary>
    public const string ExpiresHeader = "X-Test-Expires";

    protected override Task<AuthenticateResult> HandleAuthenticateAsync()
    {
        if (!Request.Headers.TryGetValue(UserHeader, out var user) || string.IsNullOrEmpty(user))
        {
            return Task.FromResult(AuthenticateResult.NoResult());
        }

        var claims = new List<Claim> { new("sub", user.ToString()) };
        claims.AddRange(Split(RolesHeader).Select(r => new Claim(ClaimTypes.Role, r)));
        claims.AddRange(Split(DepartmentsHeader).Select(d => new Claim("departments", d)));
        if (Request.Headers.TryGetValue(ExpiresHeader, out var expires) && !string.IsNullOrEmpty(expires))
        {
            claims.Add(new Claim("exp", expires.ToString()));
        }

        var ticket = new AuthenticationTicket(
            new ClaimsPrincipal(new ClaimsIdentity(claims, SchemeName)), SchemeName);
        return Task.FromResult(AuthenticateResult.Success(ticket));
    }

    private string[] Split(string header) => Request.Headers[header].ToString()
        .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
}
