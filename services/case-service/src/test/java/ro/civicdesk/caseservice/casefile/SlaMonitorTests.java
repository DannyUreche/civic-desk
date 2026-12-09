package ro.civicdesk.caseservice.casefile;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.hasItem;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;

import java.sql.Timestamp;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

class SlaMonitorTests extends CaseTestSupport {

    @Autowired
    private SlaMonitor monitor;

    @Autowired
    private JdbcClient jdbc;

    @Test
    void overdueOpenCasesAreMarkedOnceAndPausedCasesAreSkipped() throws Exception {
        RequestPostProcessor clerk = staff("clerk.taxe", "TAX", "CLERK");
        UUID overdue = submitTax(user("citizen.sla1", "CITIZEN"));
        UUID paused = submitTax(user("citizen.sla2", "CITIZEN"));

        // Put the second case on hold for the citizen: its clock stops.
        mockMvc.perform(post("/api/back-office/cases/{id}/claim", paused).with(clerk));
        mockMvc.perform(post("/api/back-office/cases/{id}/request-info", paused).with(clerk)
                .contentType(MediaType.APPLICATION_JSON).content("{\"message\": \"Lipsește adresa completă.\"}"));

        Timestamp yesterday = Timestamp.from(Instant.now().minus(1, ChronoUnit.DAYS));
        jdbc.sql("UPDATE civic_case SET sla_due_at = :due WHERE id IN (:ids)")
                .param("due", yesterday).param("ids", java.util.List.of(overdue, paused)).update();

        assertThat(monitor.markOverdueCases()).isGreaterThanOrEqualTo(1);
        assertThat(breachedAt(overdue)).isNotNull();
        assertThat(breachedAt(paused)).isNull();

        // Marked only once.
        Instant first = breachedAt(overdue);
        monitor.markOverdueCases();
        assertThat(breachedAt(overdue)).isEqualTo(first);

        mockMvc.perform(get("/api/back-office/cases/{id}", overdue).with(clerk))
                .andExpect(jsonPath("$.slaState").value("OVERDUE"))
                .andExpect(jsonPath("$.timeline[*].type", hasItem("SLA_BREACHED")));
    }

    private Instant breachedAt(UUID id) {
        return jdbc.sql("SELECT sla_breached_at FROM civic_case WHERE id = :id").param("id", id)
                .query(Timestamp.class).optional().map(Timestamp::toInstant).orElse(null);
    }
}
