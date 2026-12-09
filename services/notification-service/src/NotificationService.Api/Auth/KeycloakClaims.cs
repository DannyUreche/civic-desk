using System.Security.Claims;
using System.Text.Json;

namespace NotificationService.Api.Auth;

/// <summary>
/// Keycloak puts realm roles in a nested JSON claim ({"realm_access": {"roles": [...]}}); ASP.NET Core
/// understands flat role claims, so they are copied into ClaimTypes.Role.
/// </summary>
public static class KeycloakClaims
{
    public static void AddRoleClaims(ClaimsPrincipal principal)
    {
        if (principal.Identity is not ClaimsIdentity identity
            || identity.FindFirst("realm_access")?.Value is not { Length: > 0 } realmAccess)
        {
            return;
        }

        using var document = JsonDocument.Parse(realmAccess);
        if (!document.RootElement.TryGetProperty("roles", out var roles) || roles.ValueKind != JsonValueKind.Array)
        {
            return;
        }

        foreach (var role in roles.EnumerateArray())
        {
            if (role.GetString() is { } name && !identity.HasClaim(ClaimTypes.Role, name))
            {
                identity.AddClaim(new Claim(ClaimTypes.Role, name));
            }
        }
    }

    public static string UserId(this ClaimsPrincipal user) =>
        user.FindFirstValue("sub") ?? throw new InvalidOperationException("Token has no subject");

    /// <summary>The departments claim (Keycloak groups); a JSON array becomes one claim per value.</summary>
    public static IReadOnlyList<string> Departments(this ClaimsPrincipal user) =>
        user.FindAll("departments").Select(c => c.Value).ToList();

    public static IReadOnlyList<string> Roles(this ClaimsPrincipal user) =>
        user.FindAll(ClaimTypes.Role).Select(c => c.Value).ToList();
}
