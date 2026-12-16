package ro.civicdesk.caseservice.casefile;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.Map;
import java.util.stream.Stream;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

import com.jayway.jsonpath.JsonPath;

import ro.civicdesk.caseservice.contract.Contract;
import ro.civicdesk.caseservice.contract.Contract.Interaction;

/** Replays what document-service expects from case-service (contracts/, ADR 0022) against the real API. */
class ContractVerificationTests extends CaseTestSupport {

    private static final Contract CONTRACT = Contract.load("document-service--case-service.json");

    private static final String TAX_FORM =
            "{\"cnp\": \"1960101330011\", \"address\": \"Str. Mărăști 5, Suceava\", \"purpose\": \"BANK\"}";

    static Stream<String> interactions() {
        return CONTRACT.interactions().stream().map(Interaction::id);
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("interactions")
    void honoursTheContract(String id) throws Exception {
        Interaction interaction = CONTRACT.interaction(id);
        Map<String, String> values = setUp(interaction.state());

        MockHttpServletRequestBuilder request = request(HttpMethod.valueOf(interaction.request().method()),
                Contract.fill(interaction.request().path(), values));
        if (interaction.request().user() != null) {
            request.with(as(interaction.request().user()));
        }
        if (interaction.request().body() != null) {
            request.contentType(MediaType.APPLICATION_JSON)
                    .content(Contract.fill(interaction.request().body(), values).toString());
        }
        MockHttpServletResponse response = mockMvc.perform(request).andReturn().getResponse();

        assertThat(response.getStatus()).as(interaction.description()).isEqualTo(interaction.response().status());
        if (interaction.response().body() != null) {
            assertThat(Contract.mismatches(interaction.response().body(),
                    Contract.JSON.readTree(response.getContentAsString())))
                    .as(interaction.description())
                    .isEmpty();
        }
    }

    /** Creates the data a provider state names and returns the values its placeholders stand for. */
    private Map<String, String> setUp(String state) throws Exception {
        return switch (state) {
            case "citizen.ion owns a draft TAX_CERTIFICATE case" -> Map.of("caseId", draft("citizen.ion"));
            case "citizen.maria owns a draft TAX_CERTIFICATE case" -> Map.of("caseId", draft("citizen.maria"));
            case "citizen.ion submitted a TAX_CERTIFICATE case" ->
                    Map.of("caseId", submitTax(as("citizen.ion")).toString());
            case "the seeded request types" -> Map.of();
            default -> throw new IllegalArgumentException("Unknown provider state: " + state);
        };
    }

    private String draft(String citizen) throws Exception {
        String created = mockMvc.perform(post("/api/cases").with(as(citizen))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"requestTypeCode\": \"TAX_CERTIFICATE\", \"formData\": %s}".formatted(TAX_FORM)))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        return JsonPath.read(created, "$.id");
    }

    /** The demo account's roles and department, as Keycloak puts them in its token. */
    private static RequestPostProcessor as(String username) {
        return switch (username) {
            case "citizen.ion", "citizen.maria" -> user(username, "CITIZEN");
            case "clerk.taxe" -> staff(username, "TAX", "CLERK");
            case "clerk.urbanism" -> staff(username, "URBANISM", "CLERK");
            default -> throw new IllegalArgumentException("Unknown contract user: " + username);
        };
    }
}
