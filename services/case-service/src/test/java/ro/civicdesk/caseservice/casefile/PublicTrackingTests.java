package ro.civicdesk.caseservice.casefile;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.hasItem;
import static org.hamcrest.Matchers.not;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.when;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

import com.jayway.jsonpath.JsonPath;

import ro.civicdesk.caseservice.document.DocumentClient.DocumentInfo;

/** The public status page: registration number + access code, no account. */
class PublicTrackingTests extends CaseTestSupport {

    @Autowired
    private AttemptLimiter limiter;

    private record Submitted(UUID id, String registrationNumber, String accessCode) {
    }

    private Submitted submitTaxWithCode(RequestPostProcessor citizen) throws Exception {
        String created = mockMvc.perform(post("/api/cases").with(citizen).contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"requestTypeCode": "TAX_CERTIFICATE", "formData":
                                 {"cnp": "1960101330019", "address": "Str. Mărăști 5, Suceava", "purpose": "BANK"}}
                                """))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        UUID id = UUID.fromString(JsonPath.read(created, "$.id"));
        when(documentClient.listForCase(eq(id), anyString())).thenReturn(List.of(
                new DocumentInfo(UUID.randomUUID(), id, "ID_CARD", "id.pdf", "application/pdf", 1000, false, Instant.now())));
        String submitted = action(post("/api/cases/{id}/submit", id), citizen, null)
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        return new Submitted(id, JsonPath.read(submitted, "$.registrationNumber"), JsonPath.read(submitted, "$.accessCode"));
    }

    private org.springframework.test.web.servlet.ResultActions track(String number, String code, String client)
            throws Exception {
        return mockMvc.perform(post("/api/public/cases/track")
                .with(request -> {
                    request.setRemoteAddr(client);
                    return request;
                })
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"registrationNumber\": \"%s\", \"accessCode\": \"%s\"}".formatted(number, code)));
    }

    @Test
    void anyoneWithNumberAndCodeSeesTheProgressButNoPersonalData() throws Exception {
        Submitted c = submitTaxWithCode(user("citizen.track1", "CITIZEN"));

        // Lower case and spaces are forgiven: codes are copied from paper.
        track(" " + c.registrationNumber().toLowerCase(), c.accessCode().toLowerCase() + " ", "10.0.0.1")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.registrationNumber").value(c.registrationNumber()))
                .andExpect(jsonPath("$.status").value("IN_REVIEW"))
                .andExpect(jsonPath("$.requestTypeName.en").exists())
                .andExpect(jsonPath("$.steps[*].type", hasItem("SUBMITTED")))
                .andExpect(jsonPath("$.steps[*].type", not(hasItem("CREATED"))))
                .andExpect(jsonPath("$.formData").doesNotExist())
                .andExpect(jsonPath("$.steps[0].actorName").doesNotExist());
    }

    @Test
    void wrongCodeAndUnknownNumberGiveTheSameAnswer() throws Exception {
        Submitted c = submitTaxWithCode(user("citizen.track2", "CITIZEN"));

        track(c.registrationNumber(), "WRONG123", "10.0.0.2")
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("NOT_FOUND"));
        track("CD-1999-999999", c.accessCode(), "10.0.0.2")
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("NOT_FOUND"));
    }

    @Test
    void guessingTheCodeOfOneCaseIsBlocked() throws Exception {
        Submitted c = submitTaxWithCode(user("citizen.track3", "CITIZEN"));

        for (int i = 0; i < AttemptLimiter.MAX_FAILURES_PER_CASE; i++) {
            // Different addresses: the per-case limit holds even against a distributed guesser.
            track(c.registrationNumber(), "GUESS00" + i, "10.1.0." + i).andExpect(status().isNotFound());
        }

        track(c.registrationNumber(), c.accessCode(), "10.1.1.1")
                .andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.code").value("TOO_MANY_ATTEMPTS"));
    }

    @Test
    void oneClientCannotTryManyNumbers() throws Exception {
        for (int i = 0; i < AttemptLimiter.MAX_PER_CLIENT; i++) {
            track("CD-1998-%06d".formatted(i), "ABCDEFGH", "10.2.0.1").andExpect(status().isNotFound());
        }

        track("CD-1998-999999", "ABCDEFGH", "10.2.0.1").andExpect(status().isTooManyRequests());
    }

    @Test
    void malformedNumbersAndCodesAreAnsweredLikeWrongOnesAndNotRemembered() throws Exception {
        Submitted c = submitTaxWithCode(user("citizen.track4", "CITIZEN"));
        String hugeNumber = "CD-2026-" + "9".repeat(20_000);

        track(hugeNumber, "ABCDEFGH", "10.3.0.1")
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("NOT_FOUND"));
        track(c.registrationNumber(), c.accessCode() + "X".repeat(200), "10.3.0.1")
                .andExpect(status().isNotFound());

        assertThat(limiter.tracks("case:" + hugeNumber)).isFalse();
        // The oversized code still counts as a failure for that case.
        assertThat(limiter.tracks("case:" + c.registrationNumber())).isTrue();
    }

    @Test
    void addressesOfOneIpv6NetworkShareTheClientLimit() throws Exception {
        for (int i = 0; i < AttemptLimiter.MAX_PER_CLIENT; i++) {
            track("CD-1997-%06d".formatted(i), "ABCDEFGH", "2001:db8:7:7::" + Integer.toHexString(i + 1))
                    .andExpect(status().isNotFound());
        }

        track("CD-1997-999999", "ABCDEFGH", "2001:db8:7:7:ffff::1").andExpect(status().isTooManyRequests());
        track("CD-1997-999999", "ABCDEFGH", "2001:db8:7:8::1").andExpect(status().isNotFound());
    }

    @Test
    void trackingNeedsNoTokenButOtherPublicWritesStayClosed() throws Exception {
        mockMvc.perform(get("/api/public/request-types")).andExpect(status().isOk());
        mockMvc.perform(post("/api/public/request-types")).andExpect(status().isUnauthorized());
    }
}
