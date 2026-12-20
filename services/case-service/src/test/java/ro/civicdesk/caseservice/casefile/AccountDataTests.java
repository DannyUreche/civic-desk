package ro.civicdesk.caseservice.casefile;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.hamcrest.Matchers.hasSize;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

import com.jayway.jsonpath.JsonPath;

/** A citizen's copy of their data and the erasure of their account (ADR 0023). */
class AccountDataTests extends CaseTestSupport {

    @Autowired
    private JdbcClient jdbc;

    @Test
    void exportHoldsTheCitizensOwnRequestsOnly() throws Exception {
        RequestPostProcessor citizen = user("citizen.gdpr1", "CITIZEN");
        UUID submitted = submitTax(citizen);
        submitTax(user("citizen.gdpr2", "CITIZEN"));

        mockMvc.perform(get("/api/me/export").with(citizen))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.account.username").value("citizen.gdpr1"))
                .andExpect(jsonPath("$.account.email").value("citizen.gdpr1@example.ro"))
                .andExpect(jsonPath("$.cases", hasSize(1)))
                .andExpect(jsonPath("$.cases[0].id").value(submitted.toString()))
                .andExpect(jsonPath("$.cases[0].formData.cnp").value("1960101330011"))
                .andExpect(jsonPath("$.cases[0].timeline").isNotEmpty());
    }

    @Test
    void erasureDeletesDraftsKeepsSubmittedRequestsAndTellsTheOtherServices() throws Exception {
        RequestPostProcessor citizen = user("citizen.gdpr3", "CITIZEN");
        UUID submitted = submitTax(citizen);
        String draft = JsonPath.read(mockMvc.perform(post("/api/cases").with(citizen)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"requestTypeCode\": \"TAX_CERTIFICATE\", \"formData\": {}}"))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString(), "$.id");

        mockMvc.perform(post("/api/me/erasure").with(citizen))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.draftsDeleted").value(1))
                .andExpect(jsonPath("$.requestsKept").value(1));

        mockMvc.perform(get("/api/me/export").with(citizen))
                .andExpect(jsonPath("$.cases", hasSize(1)))
                .andExpect(jsonPath("$.cases[0].id").value(submitted.toString()));
        assertThat(jdbc.sql("""
                SELECT routing_key FROM outbox_event WHERE aggregate_type = 'ACCOUNT' AND aggregate_id = 'sub-citizen.gdpr3'
                """).query(String.class).list()).containsExactly("account.erased");
        // The draft's events held the citizen's name and e-mail address: they go with it.
        assertThat(jdbc.sql("SELECT count(*) FROM outbox_event WHERE aggregate_type = 'CASE' AND aggregate_id = :draft")
                .param("draft", draft).query(Long.class).single()).isZero();
        assertThat(jdbc.sql("SELECT count(*) FROM outbox_event WHERE aggregate_type = 'CASE' AND aggregate_id = :kept")
                .param("kept", submitted.toString()).query(Long.class).single()).isPositive();
        assertThat(jdbc.sql("""
                SELECT count(*) FROM audit_log WHERE action = 'ACCOUNT_ERASED' AND entity_id = 'sub-citizen.gdpr3'
                """).query(Long.class).single()).isEqualTo(1);
        // The history of a submitted request is still append-only.
        assertThatThrownBy(() -> jdbc.sql("DELETE FROM case_event WHERE case_id = :id").param("id", submitted).update())
                .rootCause().hasMessageContaining("case_event is append-only: DELETE is not allowed");
    }

    @Test
    void staffAccountsAreClosedByAnAdministrator() throws Exception {
        mockMvc.perform(post("/api/me/erasure").with(staff("clerk.gdpr", "TAX", "CLERK")))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("STAFF_ACCOUNT"));
    }
}
