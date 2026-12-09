package ro.civicdesk.caseservice.casefile;

import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Instant;
import java.util.Arrays;
import java.util.UUID;

import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

import com.jayway.jsonpath.JsonPath;

import ro.civicdesk.caseservice.IntegrationTest;
import ro.civicdesk.caseservice.document.DocumentClient.DocumentInfo;

/** Helpers for tests that need submitted cases. */
abstract class CaseTestSupport extends IntegrationTest {

    /** Creates, pays if needed and submits a case; document-service is mocked to report the given uploads. */
    UUID submit(RequestPostProcessor citizen, String typeCode, String formData, String... documentTypes)
            throws Exception {
        String created = mockMvc.perform(post("/api/cases").with(citizen)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"requestTypeCode\": \"%s\", \"formData\": %s}".formatted(typeCode, formData)))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        UUID id = UUID.fromString(JsonPath.read(created, "$.id"));
        when(documentClient.listForCase(eq(id), anyString())).thenReturn(Arrays.stream(documentTypes)
                .map(t -> new DocumentInfo(UUID.randomUUID(), id, t, t + ".pdf", "application/pdf", 1000, false,
                        Instant.now()))
                .toList());
        Number fee = JsonPath.read(created, "$.feeAmount");
        if (fee.doubleValue() > 0) {
            action(post("/api/cases/{id}/payment", id), citizen, "{\"simulateDecline\": false}")
                    .andExpect(status().isOk());
        }
        action(post("/api/cases/{id}/submit", id), citizen, null).andExpect(status().isOk());
        return id;
    }

    ResultActions action(MockHttpServletRequestBuilder request, RequestPostProcessor who, String json)
            throws Exception {
        request.with(who);
        if (json != null) {
            request.contentType(MediaType.APPLICATION_JSON).content(json);
        }
        return mockMvc.perform(request);
    }

    UUID submitTax(RequestPostProcessor citizen) throws Exception {
        return submit(citizen, "TAX_CERTIFICATE",
                "{\"cnp\": \"1960101330011\", \"address\": \"Str. Mărăști 5, Suceava\", \"purpose\": \"BANK\"}",
                "ID_CARD");
    }
}
