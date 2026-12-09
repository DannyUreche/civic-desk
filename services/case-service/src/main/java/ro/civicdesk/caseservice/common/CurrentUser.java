package ro.civicdesk.caseservice.common;

import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;

import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;

/**
 * The authenticated caller, extracted from the validated Keycloak token.
 * {@code accessToken} is kept so calls to other services can be made on the user's behalf.
 * {@code departments} comes from the {@code departments} claim (Keycloak groups under /departments).
 */
public record CurrentUser(String id, String username, String fullName, String email, String accessToken,
        Set<String> roles, Set<String> departments) {

    public static CurrentUser from(JwtAuthenticationToken authentication) {
        var jwt = authentication.getToken();
        String username = jwt.getClaimAsString("preferred_username");
        String name = jwt.getClaimAsString("name");
        Set<String> roles = authentication.getAuthorities().stream()
                .map(GrantedAuthority::getAuthority)
                .filter(a -> a.startsWith("ROLE_"))
                .map(a -> a.substring("ROLE_".length()))
                .collect(Collectors.toUnmodifiableSet());
        List<String> departments = jwt.getClaimAsStringList("departments");
        return new CurrentUser(
                jwt.getSubject(),
                username,
                name == null || name.isBlank() ? username : name,
                jwt.getClaimAsString("email"),
                jwt.getTokenValue(),
                roles,
                departments == null ? Set.of() : Set.copyOf(departments));
    }

    public boolean hasRole(String role) {
        return roles.contains(role);
    }

    public boolean worksIn(String department) {
        return departments.contains(department);
    }
}
