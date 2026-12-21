package ro.civicdesk.caseservice;

import java.util.List;
import java.util.Map;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.JwtRequestPostProcessor;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import ro.civicdesk.caseservice.config.KeycloakRealmRoleConverter;
import ro.civicdesk.caseservice.document.DocumentClient;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;

/**
 * Base class for tests that start the whole application against a Testcontainers PostgreSQL.
 * All subclasses share one Spring context (and one database container), so the suite stays fast.
 */
// Background jobs are off: tests trigger them explicitly. MockMvc reaches only the main context, so the actuator
// (health, metrics) stays on it instead of its own port.
@SpringBootTest(properties = {"civicdesk.scheduling.enabled=false", "civicdesk.public-cache-ttl=PT0S", "management.server.port="})
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
public abstract class IntegrationTest {

    @Autowired
    protected MockMvc mockMvc;

    /** document-service is another process: replaced by a mock, declared here so all tests share one context. */
    @MockitoBean
    protected DocumentClient documentClient;

    /** A JWT like the ones Keycloak issues, for a user with the given realm roles. */
    protected static JwtRequestPostProcessor user(String username, String... roles) {
        return jwt()
                .jwt(token -> token
                        .subject("sub-" + username)
                        .claim("preferred_username", username)
                        .claim("name", "Test " + username)
                        .claim("email", username + "@example.ro")
                        .claim("realm_access", Map.of("roles", List.of(roles))))
                // Same role mapping as production, so tests also cover it.
                .authorities(new KeycloakRealmRoleConverter());
    }

    /** A city hall employee: realm roles plus the Keycloak {@code departments} claim. */
    protected static JwtRequestPostProcessor staff(String username, String department, String... roles) {
        return jwt()
                .jwt(token -> token
                        .subject("sub-" + username)
                        .claim("preferred_username", username)
                        .claim("name", "Test " + username)
                        .claim("realm_access", Map.of("roles", List.of(roles)))
                        .claim("departments", List.of(department)))
                .authorities(new KeycloakRealmRoleConverter());
    }
}
