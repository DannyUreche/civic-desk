package ro.civicdesk.caseservice.casefile;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.greaterThanOrEqualTo;
import static org.hamcrest.Matchers.hasSize;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.LocalDate;
import java.time.ZoneId;

import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

/** Home-page totals (public) and the clerk's dashboard (own departments only). */
class StatsApiTests extends CaseTestSupport {

    private final RequestPostProcessor taxClerk = staff("clerk.stats", "TAX", "CLERK");
    private final RequestPostProcessor urbanismClerk = staff("clerk.stats2", "URBANISM", "CLERK");

    @Test
    void publicTotalsNeedNoToken() throws Exception {
        submitTax(user("citizen.stats1", "CITIZEN"));
        mockMvc.perform(get("/api/public/stats"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.submittedTotal", greaterThanOrEqualTo(1)))
                .andExpect(jsonPath("$.serviceCount", greaterThanOrEqualTo(1)));
    }

    @Test
    void dashboardCountsOnlyTheClerksDepartments() throws Exception {
        submitTax(user("citizen.stats2", "CITIZEN"));
        String today = LocalDate.now(ZoneId.of("Europe/Bucharest")).toString();

        mockMvc.perform(get("/api/back-office/stats").with(taxClerk))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.unassigned", greaterThanOrEqualTo(1)))
                .andExpect(jsonPath("$.submittedPerDay", hasSize(StatsService.CHART_DAYS)))
                .andExpect(jsonPath("$.submittedPerDay[13].date").value(today))
                .andExpect(jsonPath("$.submittedPerDay[13].count", greaterThanOrEqualTo(1)));

        // A tax case never shows up in the urbanism figures.
        int before = todayCount(urbanismClerk);
        submitTax(user("citizen.stats4", "CITIZEN"));
        org.assertj.core.api.Assertions.assertThat(todayCount(urbanismClerk)).isEqualTo(before);
    }

    private int todayCount(RequestPostProcessor who) throws Exception {
        String body = mockMvc.perform(get("/api/back-office/stats").with(who))
                .andReturn().getResponse().getContentAsString();
        return com.jayway.jsonpath.JsonPath.read(body, "$.submittedPerDay[13].count");
    }

    @Test
    void issueMapShowsSubmittedReportsWithoutPersonalData() throws Exception {
        String report = """
                {"category": "POTHOLE", "location": {"lat": 47.64123456, "lng": 26.24567891},
                 "address": "Str. Ana Ipătescu 3", "description": "Groapă adâncă în dreptul blocului meu."}
                """;
        submit(user("citizen.map1", "CITIZEN"), "PUBLIC_ISSUE_REPORT", report, "PHOTO");
        // A draft is not public yet.
        mockMvc.perform(post("/api/cases").with(user("citizen.map2", "CITIZEN"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"requestTypeCode\": \"PUBLIC_ISSUE_REPORT\", \"formData\": %s}"
                                .formatted(report.replace("47.64123456", "47.6299"))))
                .andExpect(status().isCreated());

        String body = mockMvc.perform(get("/api/public/issue-map"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[?(@.lat == 47.6412 && @.lng == 26.2457)].category").value("POTHOLE"))
                .andExpect(jsonPath("$[?(@.lat == 47.6412)].resolved").value(false))
                .andExpect(jsonPath("$[?(@.lat == 47.6299)]").isEmpty())
                .andReturn().getResponse().getContentAsString();
        assertThat(body).doesNotContain("Ipătescu", "blocului", "citizen.map1", "CD-");
    }

    @Test
    void citizensCannotReadTheDashboard() throws Exception {
        mockMvc.perform(get("/api/back-office/stats").with(user("citizen.stats3", "CITIZEN")))
                .andExpect(status().isForbidden());
    }
}
