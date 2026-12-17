package ro.civicdesk.caseservice;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;

/** The Prometheus endpoint (ADR 0025). In MockMvc tests the management port is not separate. */
class MetricsTests extends IntegrationTest {

    @Test
    void prometheusEndpointIsOpenAndHasTheBusinessGauges() throws Exception {
        mockMvc.perform(get("/api/public/request-types")).andExpect(status().isOk());

        String body = mockMvc.perform(get("/metrics"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();

        assertThat(body)
                .contains("civicdesk_cases{application=\"case-service\",status=\"DRAFT\"}")
                .contains("civicdesk_cases_overdue{application=\"case-service\"}")
                .contains("civicdesk_outbox_pending{application=\"case-service\"}")
                .contains("civicdesk_outbox_oldest_age_seconds{application=\"case-service\"}")
                .contains("http_server_requests_seconds_bucket{");
    }
}
