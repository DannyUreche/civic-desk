using System.Security.Claims;
using System.Text.Json;

namespace DocumentService.Api.Auth;

/// <summary>
/// Keycloak puts realm roles in a nested JSON claim: {"realm_access": {"roles": ["CITIZEN"]}}.
/// ASP.NET Core only understands flat role claims, so they are copied into ClaimTypes.Role.
/// </summary>
public static class KeycloakRoles
{
    public const string Citizen = "CITIZEN";
    public const string Clerk = "CLERK";
    public const string HeadOfDepartment = "HEAD_OF_DEPARTMENT";
    /// <summary>An organization that publishes dossiers (ADR 0018), e.g. an employer.</summary>
    public const string Employer = "EMPLOYER";

    /// <summary>Policy name: city hall employees (clerks and heads of department).</summary>
    public const string Staff = "STAFF";

    public static void AddRoleClaims(ClaimsPrincipal principal)
    {
        if (principal.Identity is not ClaimsIdentity identity)
        {
            return;
        }

        var realmAccess = identity.FindFirst("realm_access")?.Value;
        if (string.IsNullOrEmpty(realmAccess))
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

    /// <summary>Stable user id: the token's subject.</summary>
    public static string UserId(this ClaimsPrincipal user) =>
        user.FindFirstValue("sub") ?? user.FindFirstValue(ClaimTypes.NameIdentifier)
        ?? throw new InvalidOperationException("Token has no subject");

    /// <summary>The user's full name as Keycloak sends it ("name"), else the username.</summary>
    public static string DisplayName(this ClaimsPrincipal user)
    {
        var name = user.FindFirstValue("name");
        if (string.IsNullOrWhiteSpace(name))
        {
            name = $"{user.FindFirstValue("given_name")} {user.FindFirstValue("family_name")}".Trim();
        }

        return string.IsNullOrWhiteSpace(name) ? user.FindFirstValue("preferred_username") ?? user.UserId() : name;
    }
}
