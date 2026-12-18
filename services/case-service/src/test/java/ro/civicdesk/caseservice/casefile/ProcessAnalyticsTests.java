package ro.civicdesk.caseservice.casefile;

import static org.hamcrest.Matchers.greaterThanOrEqualTo;
import static org.hamcrest.Matchers.hasItem;
import static org.hamcrest.Matchers.lessThanOrEqualTo;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

/** Process analytics (ADR 0032): time per phase from the case events, for heads of their own departments only. */
class ProcessAnalyticsTests extends CaseTestSupport {

    @Test
    void phasesFollowTheRequestFromPreCheckToDecision() throws Exception {
        RequestPostProcessor citizen = user("citizen.flow1", "CITIZEN");
        RequestPostProcessor head = staff("head.taxflow", "TAX", "CLERK", "HEAD_OF_DEPARTMENT");
        UUID id = submitTax(citizen);
        action(post("/api/back-office/cases/{id}/claim", id), head, null).andExpect(status().isOk());
        action(post("/api/back-office/cases/{id}/request-info", id), head, "{\"message\": \"Lipsește pagina 2.\"}")
                .andExpect(status().isOk());
        action(post("/api/cases/{id}/info-response", id), citizen, "{\"message\": \"Am adăugat-o.\"}")
                .andExpect(status().isOk());

        // Open, with the clerk again after the citizen answered.
        mockMvc.perform(get("/api/back-office/analytics").with(head))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.days").value(90))
                .andExpect(jsonPath("$.phases[*].phase", hasItem("CITIZEN")))
                .andExpect(jsonPath("$.phases[?(@.phase == 'CLERK')].current", hasItem(greaterThanOrEqualTo(1))))
                .andExpect(jsonPath("$.stuck.length()", lessThanOrEqualTo(5)));

        action(post("/api/back-office/cases/{id}/decision", id), head,
                "{\"decision\": \"REJECT\", \"reason\": \"Datorii restante.\"}").andExpect(status().isOk());

        mockMvc.perform(get("/api/back-office/analytics").param("days", "30").with(head))
                .andExpect(jsonPath("$.days").value(30))
                .andExpect(jsonPath("$.decided", greaterThanOrEqualTo(1)))
                .andExpect(jsonPath("$.phases[0].phase").value("PRE_CHECK"))
                .andExpect(jsonPath("$.phases[?(@.phase == 'QUEUE')].finished", hasItem(greaterThanOrEqualTo(1))))
                .andExpect(jsonPath("$.phases[?(@.phase == 'CITIZEN')].finished", hasItem(greaterThanOrEqualTo(1))))
                .andExpect(jsonPath("$.types[?(@.requestType == 'TAX_CERTIFICATE')].decided",
                        hasItem(greaterThanOrEqualTo(1))))
                .andExpect(jsonPath("$.stuck[?(@.caseId == '%s')]".formatted(id)).isEmpty());
    }

    @Test
    void onlyHeadsSeeItAndOnlyForTheirDepartments() throws Exception {
        mockMvc.perform(get("/api/back-office/analytics").with(staff("clerk.flow", "TAX", "CLERK")))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/back-office/analytics").param("days", "7")
                        .with(staff("head.flow", "TAX", "CLERK", "HEAD_OF_DEPARTMENT")))
                .andExpect(status().isUnprocessableContent())
                .andExpect(jsonPath("$.errors[0].code").value("INVALID_VALUE"));
        // The tax requests of the other test are not counted for urbanism.
        mockMvc.perform(get("/api/back-office/analytics").with(staff("head.urbflow", "URBANISM", "CLERK",
                        "HEAD_OF_DEPARTMENT")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.types[?(@.requestType == 'TAX_CERTIFICATE')]").isEmpty());
    }
}
