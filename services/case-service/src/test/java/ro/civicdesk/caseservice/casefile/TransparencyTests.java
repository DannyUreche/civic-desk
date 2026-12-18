package ro.civicdesk.caseservice.casefile;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.startsWith;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Clock;
import java.time.Duration;
import java.time.LocalDate;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.support.TransactionTemplate;

import ro.civicdesk.caseservice.config.TimeConfig;
import ro.civicdesk.caseservice.transparency.AuditAnchors;

/** Transparency (ADR 0031): open data without personal data, and daily anchors that expose a rewritten chain. */
class TransparencyTests extends CaseTestSupport {

    @Autowired
    private JdbcClient jdbc;

    @Autowired
    private TransactionTemplate tx;

    @Autowired
    private Clock clock;

    @Test
    void openDataCountsRequestsWithoutNamingAnyone() throws Exception {
        submitTax(user("citizen.open1", "CITIZEN"));
        String month = LocalDate.now(TimeConfig.ROMANIA).toString().substring(0, 7);

        String json = mockMvc.perform(get("/api/public/open-data/requests.json"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[?(@.month == '%s' && @.requestType == 'TAX_CERTIFICATE')].department"
                        .formatted(month)).value("TAX"))
                .andReturn().getResponse().getContentAsString();
        assertThat(json).doesNotContain("citizen.open1", "1960101330011", "Mărăști", "CD-");

        mockMvc.perform(get("/api/public/open-data/requests.csv"))
                .andExpect(status().isOk())
                .andExpect(header().string("Content-Type", startsWith("text/csv")))
                .andExpect(header().string("Content-Disposition", containsString("civicdesk-requests.csv")))
                .andExpect(content().string(startsWith(
                        "month,department,request_type,submitted,approved,rejected,open,median_days,on_time_percent\r\n")))
                .andExpect(content().string(containsString(month + ",TAX,TAX_CERTIFICATE,")));
    }

    @Test
    void anchorsExposeARecomputedChain() throws Exception {
        submitTax(user("citizen.anchor1", "CITIZEN")); // at least one audit entry today
        // Seen from tomorrow, today is a finished day and gets its anchor.
        var tomorrow = new AuditAnchors(jdbc, Clock.offset(clock, Duration.ofDays(1)));
        tomorrow.anchorFinishedDays();
        String today = LocalDate.now(TimeConfig.ROMANIA).toString();

        mockMvc.perform(get("/api/public/audit-anchors"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[?(@.day == '%s')].lastHash".formatted(today)).exists());
        assertThat(tomorrow.anchorFinishedDays()).isZero(); // once per day

        long anchored = jdbc.sql("SELECT last_entry_id FROM audit_anchor WHERE day = CAST(:day AS date)")
                .param("day", today).query(Long.class).single();
        String hash = jdbc.sql("SELECT hash FROM audit_log WHERE id = :id").param("id", anchored)
                .query(String.class).single();
        // Someone rewrites the history and recomputes the hashes: the chain alone would look intact again.
        rewriteHash(anchored, "f".repeat(64));
        try {
            mockMvc.perform(get("/api/admin/audit/verify").with(user("admin.anchor", "ADMIN")))
                    .andExpect(jsonPath("$.valid").value(false))
                    .andExpect(jsonPath("$.firstBrokenAnchor").value(today));
        } finally {
            rewriteHash(anchored, hash); // other tests share this database
        }
        mockMvc.perform(get("/api/admin/audit/verify").with(user("admin.anchor", "ADMIN")))
                .andExpect(jsonPath("$.valid").value(true))
                .andExpect(jsonPath("$.firstBrokenAnchor").doesNotExist());
    }

    private void rewriteHash(long id, String hash) {
        tx.executeWithoutResult(status -> {
            jdbc.sql("ALTER TABLE audit_log DISABLE TRIGGER audit_log_append_only").update();
            jdbc.sql("UPDATE audit_log SET hash = :hash WHERE id = :id").param("hash", hash).param("id", id).update();
            jdbc.sql("ALTER TABLE audit_log ENABLE TRIGGER audit_log_append_only").update();
        });
    }
}
