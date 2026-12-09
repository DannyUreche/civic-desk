package ro.civicdesk.caseservice.common;

import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;

/**
 * The authenticated caller, extracted from the validated Keycloak token.
 * {@code accessToken} is kept so calls to other services can be made on the user's behalf.
 */
public record CurrentUser(String id, String username, String fullName, String email, String accessToken) {

    public static CurrentUser from(JwtAuthenticationToken authentication) {
        var jwt = authentication.getToken();
        String username = jwt.getClaimAsString("preferred_username");
        String name = jwt.getClaimAsString("name");
        return new CurrentUser(
                jwt.getSubject(),
                username,
                name == null || name.isBlank() ? username : name,
                jwt.getClaimAsString("email"),
                jwt.getTokenValue());
    }
}
