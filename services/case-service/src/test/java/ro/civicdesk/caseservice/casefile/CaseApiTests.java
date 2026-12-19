package ro.civicdesk.caseservice.casefile;

import static org.hamcrest.Matchers.hasItems;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doNothing;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MvcResult;

import com.jayway.jsonpath.JsonPath;

import ro.civicdesk.caseservice.IntegrationTest;
import ro.civicdesk.caseservice.document.DocumentClient.DocumentInfo;
import ro.civicdesk.caseservice.document.HttpDocumentClient.DocumentServiceUnavailableException;

class CaseApiTests extends IntegrationTest {

    private static final String VALID_URBANISM_DATA = """
            {"propertyAddress": "Str. Ștefan cel Mare 1, Suceava", "cadastralNumber": "12345",
             "landBookNumber": "67890", "surfaceSqm": 450, "purpose": "BUILD",
             "description": "Construire locuință P+1 cu garaj și împrejmuire."}
            """;

    private UUID createDraft(String username, String typeCode, String formData) throws Exception {
        MvcResult result = mockMvc.perform(post("/api/cases").with(user(username, "CITIZEN"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"requestTypeCode\": \"%s\", \"formData\": %s}".formatted(typeCode, formData)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.status").value("DRAFT"))
                .andExpect(jsonPath("$.registrationNumber").doesNotExist())
                .andReturn();
        return UUID.fromString(JsonPath.read(result.getResponse().getContentAsString(), "$.id"));
    }

    private void documentsUploaded(UUID caseId, String... types) {
        List<DocumentInfo> docs = java.util.Arrays.stream(types)
                .map(t -> new DocumentInfo(UUID.randomUUID(), caseId, t, t + ".pdf", "application/pdf", 1000, false, Instant.now()))
                .toList();
        when(documentClient.listForCase(eq(caseId), anyString())).thenReturn(docs);
    }

    @Test
    void citizenCompletesTheWholeFlowForAPaidRequest() throws Exception {
        UUID id = createDraft("citizen.flow", "URBANISM_CERTIFICATE", "{}");

        // Incomplete form and no documents: every problem is reported at once.
        documentsUploaded(id);
        mockMvc.perform(post("/api/cases/{id}/submit", id).with(user("citizen.flow", "CITIZEN")))
                .andExpect(status().isUnprocessableContent())
                .andExpect(jsonPath("$.errors[*].field", hasItems("propertyAddress", "cadastralNumber",
                        "documents.ID_CARD", "documents.SITE_PLAN")));

        mockMvc.perform(put("/api/cases/{id}/form-data", id).with(user("citizen.flow", "CITIZEN"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"formData\": " + VALID_URBANISM_DATA + "}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.formData.cadastralNumber").value("12345"));
        documentsUploaded(id, "ID_CARD", "PROPERTY_DEED", "LAND_BOOK_EXTRACT", "SITE_PLAN");

        mockMvc.perform(post("/api/cases/{id}/submit", id).with(user("citizen.flow", "CITIZEN")))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("PAYMENT_REQUIRED"));

        mockMvc.perform(post("/api/cases/{id}/payment", id).with(user("citizen.flow", "CITIZEN"))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"simulateDecline\": true}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("PAYMENT_DECLINED"));

        mockMvc.perform(post("/api/cases/{id}/payment", id).with(user("citizen.flow", "CITIZEN"))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"simulateDecline\": false}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.paymentReference").value(org.hamcrest.Matchers.startsWith("SIM-")));

        mockMvc.perform(post("/api/cases/{id}/submit", id).with(user("citizen.flow", "CITIZEN")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.registrationNumber").value(org.hamcrest.Matchers.matchesPattern("CD-\\d{4}-\\d{6}")))
                .andExpect(jsonPath("$.accessCode").value(org.hamcrest.Matchers.matchesPattern("[A-Z2-9]{8}")));
        verify(documentClient).lockCase(eq(id), anyString());

        mockMvc.perform(get("/api/cases/{id}", id).with(user("citizen.flow", "CITIZEN")))
                .andExpect(status().isOk())
                // The workflow started in the same transaction and the pre-check moved it to review.
                .andExpect(jsonPath("$.status").value("IN_REVIEW"))
                .andExpect(jsonPath("$.slaDueAt").exists())
                .andExpect(jsonPath("$.timeline[*].type",
                        hasItems("CREATED", "PAYMENT_COMPLETED", "SUBMITTED", "PRE_CHECK_COMPLETED")));

        // Submitted cases are frozen.
        mockMvc.perform(put("/api/cases/{id}/form-data", id).with(user("citizen.flow", "CITIZEN"))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"formData\": {}}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("NOT_A_DRAFT"));
        mockMvc.perform(post("/api/cases/{id}/submit", id).with(user("citizen.flow", "CITIZEN")))
                .andExpect(status().isConflict());

        mockMvc.perform(get("/api/cases").with(user("citizen.flow", "CITIZEN")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].id").value(id.toString()))
                .andExpect(jsonPath("$.items[0].requestTypeName.ro").value("Certificat de urbanism"));
    }

    @Test
    void freeRequestNeedsNoPayment() throws Exception {
        UUID id = createDraft("citizen.free", "PUBLIC_ISSUE_REPORT", """
                {"category": "POTHOLE", "location": {"lat": 47.6514, "lng": 26.2556},
                 "description": "Groapă mare pe banda întâi, periculoasă noaptea."}
                """);
        documentsUploaded(id, "PHOTO");

        mockMvc.perform(post("/api/cases/{id}/submit", id).with(user("citizen.free", "CITIZEN")))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/cases/{id}/payment", id).with(user("citizen.free", "CITIZEN"))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"simulateDecline\": false}"))
                .andExpect(status().isConflict());
    }

    @Test
    void citizensCannotSeeOrSubmitOtherCitizensCases() throws Exception {
        UUID id = createDraft("citizen.owner", "TAX_CERTIFICATE", "{}");

        mockMvc.perform(get("/api/cases/{id}", id).with(user("citizen.intruder", "CITIZEN")))
                .andExpect(status().isNotFound());
        mockMvc.perform(post("/api/cases/{id}/submit", id).with(user("citizen.intruder", "CITIZEN")))
                .andExpect(status().isNotFound());
        verify(documentClient, never()).lockCase(eq(id), any());
    }

    @Test
    void onlyCitizensUseTheCitizenApi() throws Exception {
        mockMvc.perform(get("/api/cases").with(user("clerk.urbanism", "CLERK")))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/cases"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void draftsCanOnlyBeCreatedForActiveTypes() throws Exception {
        mockMvc.perform(post("/api/cases").with(user("citizen.ion", "CITIZEN"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"requestTypeCode\": \"DOES_NOT_EXIST\", \"formData\": {}}"))
                .andExpect(status().isNotFound());
    }

    @Test
    void aMissingRequestTypeOrAnUnreadableBodyIsTheClientsError() throws Exception {
        mockMvc.perform(post("/api/cases").with(user("citizen.ion", "CITIZEN"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"requestTypeCode\": null, \"formData\": {}}"))
                .andExpect(status().isUnprocessableContent())
                .andExpect(jsonPath("$.errors[0].field").value("requestTypeCode"))
                .andExpect(jsonPath("$.errors[0].code").value("REQUIRED"));

        mockMvc.perform(post("/api/cases").with(user("citizen.ion", "CITIZEN"))
                        .contentType(MediaType.APPLICATION_JSON).content("{not json"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("MALFORMED_REQUEST"));
        mockMvc.perform(get("/api/cases/{id}", "not-a-uuid").with(user("citizen.ion", "CITIZEN")))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("MALFORMED_REQUEST"));
    }

    @Test
    void submissionStaysADraftWhenDocumentsCannotBeLocked() throws Exception {
        UUID id = createDraft("citizen.lock", "TAX_CERTIFICATE",
                "{\"cnp\": \"1960101330019\", \"address\": \"Str. Mărăști 5, Suceava\", \"purpose\": \"BANK\"}");
        documentsUploaded(id, "ID_CARD");
        doThrow(new DocumentServiceUnavailableException(new RuntimeException("down")))
                .when(documentClient).lockCase(eq(id), anyString());

        // The documents are locked before a registration number is taken: no number is used up.
        mockMvc.perform(post("/api/cases/{id}/submit", id).with(user("citizen.lock", "CITIZEN")))
                .andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.code").value("DOCUMENT_SERVICE_UNAVAILABLE"));
        mockMvc.perform(get("/api/cases/{id}", id).with(user("citizen.lock", "CITIZEN")))
                .andExpect(jsonPath("$.status").value("DRAFT"))
                .andExpect(jsonPath("$.registrationNumber").doesNotExist());

        doNothing().when(documentClient).lockCase(eq(id), anyString());
        mockMvc.perform(post("/api/cases/{id}/submit", id).with(user("citizen.lock", "CITIZEN")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.registrationNumber").exists());
    }
}
