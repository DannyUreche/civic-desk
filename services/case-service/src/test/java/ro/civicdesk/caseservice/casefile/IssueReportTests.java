package ro.civicdesk.caseservice.casefile;

import static org.hamcrest.Matchers.hasSize;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

/** Duplicate issue reports (ADR 0024): nearby open reports, support instead of a second report, the clerk's view. */
class IssueReportTests extends CaseTestSupport {

    private static String report(String category, double lat, double lng) {
        return """
                {"category": "%s", "location": {"lat": %s, "lng": %s},
                 "description": "Problema descrisă suficient de detaliat pentru validare."}
                """.formatted(category, lat, lng);
    }

    private UUID file(RequestPostProcessor citizen, String category, double lat, double lng) throws Exception {
        return submit(citizen, "PUBLIC_ISSUE_REPORT", report(category, lat, lng), "PHOTO");
    }

    @Test
    void citizensSeeOpenReportsOfTheSameCategoryNearby() throws Exception {
        RequestPostProcessor reporter = user("citizen.dup1", "CITIZEN");
        RequestPostProcessor neighbour = user("citizen.dup2", "CITIZEN");
        UUID pothole = file(reporter, "POTHOLE", 47.7100, 26.2100);

        // About 11 m north: the same problem.
        mockMvc.perform(get("/api/cases/nearby-issues").with(neighbour)
                        .param("lat", "47.7101").param("lng", "26.2100").param("category", "POTHOLE"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$", hasSize(1)))
                .andExpect(jsonPath("$[0].id").value(pothole.toString()))
                .andExpect(jsonPath("$[0].distanceMeters").value(11))
                .andExpect(jsonPath("$[0].mine").value(false))
                .andExpect(jsonPath("$[0].applicantName").doesNotExist())
                .andExpect(jsonPath("$[0].registrationNumber").doesNotExist());
        // Another category, or 110 m away: a different problem.
        mockMvc.perform(get("/api/cases/nearby-issues").with(neighbour)
                        .param("lat", "47.7101").param("lng", "26.2100").param("category", "LIGHTING"))
                .andExpect(jsonPath("$", hasSize(0)));
        mockMvc.perform(get("/api/cases/nearby-issues").with(neighbour)
                        .param("lat", "47.7110").param("lng", "26.2100").param("category", "POTHOLE"))
                .andExpect(jsonPath("$", hasSize(0)));
        mockMvc.perform(get("/api/cases/nearby-issues").with(reporter)
                        .param("lat", "47.7100").param("lng", "26.2100").param("category", "POTHOLE"))
                .andExpect(jsonPath("$[0].mine").value(true));
    }

    @Test
    void coordinatesOutsideTheGlobeAreRejected() throws Exception {
        RequestPostProcessor citizen = user("citizen.dup9", "CITIZEN");
        for (String lat : new String[] {"1e309", "NaN", "-Infinity", "90.5"}) {
            mockMvc.perform(get("/api/cases/nearby-issues").with(citizen)
                            .param("lat", lat).param("lng", "26.25").param("category", "LIGHTING"))
                    .andExpect(status().isUnprocessableContent())
                    .andExpect(jsonPath("$.errors[0].code").value("INVALID_LOCATION"));
        }
        mockMvc.perform(get("/api/cases/nearby-issues").with(citizen)
                        .param("lat", "47.65").param("lng", "east").param("category", "LIGHTING"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("MALFORMED_REQUEST"));
    }

    @Test
    void supportCountsOncePerCitizenAndNotForTheReporter() throws Exception {
        RequestPostProcessor reporter = user("citizen.dup3", "CITIZEN");
        RequestPostProcessor neighbour = user("citizen.dup4", "CITIZEN");
        UUID garbage = file(reporter, "GARBAGE", 47.7200, 26.2200);

        mockMvc.perform(post("/api/cases/{id}/support", garbage).with(neighbour))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.supporters").value(1));
        mockMvc.perform(post("/api/cases/{id}/support", garbage).with(neighbour))
                .andExpect(jsonPath("$.supporters").value(1));
        mockMvc.perform(post("/api/cases/{id}/support", garbage).with(reporter))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("OWN_REPORT"));
        mockMvc.perform(get("/api/cases/nearby-issues").with(neighbour)
                        .param("lat", "47.7200").param("lng", "26.2200").param("category", "GARBAGE"))
                .andExpect(jsonPath("$[0].supporters").value(1))
                .andExpect(jsonPath("$[0].supportedByMe").value(true));
        mockMvc.perform(get("/api/public/issue-map"))
                .andExpect(jsonPath("$[?(@.lat == 47.72 && @.lng == 26.22)].reports").value(2));

        // A draft is not open to support yet.
        String draft = mockMvc.perform(post("/api/cases").with(reporter).contentType(MediaType.APPLICATION_JSON)
                        .content("{\"requestTypeCode\": \"PUBLIC_ISSUE_REPORT\", \"formData\": {}}"))
                .andReturn().getResponse().getContentAsString();
        String draftId = com.jayway.jsonpath.JsonPath.read(draft, "$.id");
        mockMvc.perform(post("/api/cases/{id}/support", draftId).with(neighbour))
                .andExpect(status().isNotFound());
    }

    @Test
    void theClerkSeesSupportersAndSimilarReportsOfTheirDepartmentOnly() throws Exception {
        UUID first = file(user("citizen.dup5", "CITIZEN"), "LIGHTING", 47.7300, 26.2300);
        UUID second = file(user("citizen.dup6", "CITIZEN"), "LIGHTING", 47.7301, 26.2301);
        mockMvc.perform(post("/api/cases/{id}/support", first).with(user("citizen.dup7", "CITIZEN")))
                .andExpect(status().isOk());

        mockMvc.perform(get("/api/back-office/cases/{id}/nearby-issues", first)
                        .with(staff("clerk.dup", "PUBLIC_WORKS", "CLERK")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.supporters").value(1))
                .andExpect(jsonPath("$.nearby", hasSize(1)))
                .andExpect(jsonPath("$.nearby[0].id").value(second.toString()))
                .andExpect(jsonPath("$.nearby[0].registrationNumber").isNotEmpty());
        mockMvc.perform(get("/api/back-office/cases/{id}/nearby-issues", first)
                        .with(staff("clerk.dup.tax", "TAX", "CLERK")))
                .andExpect(status().isNotFound());
    }
}
