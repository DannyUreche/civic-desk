package ro.civicdesk.caseservice;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class CaseServiceApplicationTests {

    @Autowired
    private MockMvc mockMvc;

    @Test
    void healthIsPublicAndUp() throws Exception {
        mockMvc.perform(get("/health"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("UP"));
    }

    @Test
    void meRequiresAuthentication() throws Exception {
        mockMvc.perform(get("/api/me"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void meReturnsRolesAndDepartmentsFromToken() throws Exception {
        mockMvc.perform(get("/api/me").with(jwt()
                        .jwt(token -> token
                                .subject("user-123")
                                .claim("preferred_username", "clerk.urbanism")
                                .claim("realm_access", Map.of("roles", List.of("CLERK")))
                                .claim("departments", List.of("URBANISM")))
                        .authorities(new SimpleGrantedAuthority("ROLE_CLERK"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.username").value("clerk.urbanism"))
                .andExpect(jsonPath("$.roles[0]").value("CLERK"))
                .andExpect(jsonPath("$.departments[0]").value("URBANISM"));
    }
}
