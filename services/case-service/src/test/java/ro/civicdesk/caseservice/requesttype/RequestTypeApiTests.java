package ro.civicdesk.caseservice.requesttype;

import static org.hamcrest.Matchers.hasItems;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;

import ro.civicdesk.caseservice.IntegrationTest;

class RequestTypeApiTests extends IntegrationTest {

    private static String body(String code, String extra) {
        return """
                {
                  "code": "%s",
                  "name": {"ro": "Autorizație de construire", "en": "Building permit"},
                  "description": {"ro": "Descriere", "en": "Description"},
                  "department": "URBANISM",
                  "slaDays": 30,
                  "fee": 100.00,
                  "processKey": "civicCase",
                  "requiresApproval": true,
                  "formSchema": {"fields": [
                    {"name": "address", "type": "TEXT", "required": true,
                     "label": {"ro": "Adresa", "en": "Address"}}
                  ]},
                  "requiredDocuments": [
                    {"code": "ID_CARD", "required": true, "maxSizeMb": 10,
                     "acceptedTypes": ["application/pdf"],
                     "label": {"ro": "Act de identitate", "en": "Identity document"}}
                  ],
                  "active": true
                  %s
                }
                """.formatted(code, extra);
    }

    @Test
    void publicCatalogListsTheSeededTypesWithoutLogin() throws Exception {
        mockMvc.perform(get("/api/public/request-types"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[*].code", hasItems("TAX_CERTIFICATE", "URBANISM_CERTIFICATE", "PUBLIC_ISSUE_REPORT")));

        mockMvc.perform(get("/api/public/request-types/URBANISM_CERTIFICATE"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.name.ro").value("Certificat de urbanism"))
                .andExpect(jsonPath("$.slaDays").value(30))
                .andExpect(jsonPath("$.formSchema.fields[0].name").value("propertyAddress"))
                .andExpect(jsonPath("$.requiredDocuments.length()").value(4));
    }

    @Test
    void unknownTypeIs404() throws Exception {
        mockMvc.perform(get("/api/public/request-types/NOPE"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("NOT_FOUND"));
    }

    @Test
    void onlyAdminsCanManageTypes() throws Exception {
        mockMvc.perform(post("/api/admin/request-types").contentType(MediaType.APPLICATION_JSON)
                        .content(body("BUILDING_PERMIT_X", "")))
                .andExpect(status().isUnauthorized());

        mockMvc.perform(post("/api/admin/request-types").with(user("citizen.ion", "CITIZEN"))
                        .contentType(MediaType.APPLICATION_JSON).content(body("BUILDING_PERMIT_X", "")))
                .andExpect(status().isForbidden());
    }

    @Test
    void adminCreatesAndUpdatesATypeWithOptimisticLocking() throws Exception {
        mockMvc.perform(post("/api/admin/request-types").with(user("admin", "ADMIN"))
                        .contentType(MediaType.APPLICATION_JSON).content(body("BUILDING_PERMIT", "")))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.version").value(0));

        mockMvc.perform(get("/api/public/request-types/BUILDING_PERMIT"))
                .andExpect(status().isOk());

        mockMvc.perform(put("/api/admin/request-types/BUILDING_PERMIT").with(user("admin", "ADMIN"))
                        .contentType(MediaType.APPLICATION_JSON).content(body("BUILDING_PERMIT", ", \"version\": 0")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.version").value(1));

        // A second admin still holding version 0 must not overwrite the change.
        mockMvc.perform(put("/api/admin/request-types/BUILDING_PERMIT").with(user("admin", "ADMIN"))
                        .contentType(MediaType.APPLICATION_JSON).content(body("BUILDING_PERMIT", ", \"version\": 0")))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("STALE_VERSION"));

        mockMvc.perform(post("/api/admin/request-types").with(user("admin", "ADMIN"))
                        .contentType(MediaType.APPLICATION_JSON).content(body("BUILDING_PERMIT", "")))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("ALREADY_EXISTS"));
    }

    @Test
    void invalidDefinitionIsRejectedWithFieldErrors() throws Exception {
        String invalid = body("bad code", "").replace("\"slaDays\": 30", "\"slaDays\": 0");

        mockMvc.perform(post("/api/admin/request-types").with(user("admin", "ADMIN"))
                        .contentType(MediaType.APPLICATION_JSON).content(invalid))
                .andExpect(status().isUnprocessableContent())
                .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"))
                .andExpect(jsonPath("$.errors[*].field", hasItems("code", "slaDays")));
    }

    @Test
    void processKeyMustNameADeployedProcess() throws Exception {
        String unknownProcess = body("NO_SUCH_PROCESS_TYPE", "").replace("\"civicCase\"", "\"noSuchProcess\"");

        mockMvc.perform(post("/api/admin/request-types").with(user("admin", "ADMIN"))
                        .contentType(MediaType.APPLICATION_JSON).content(unknownProcess))
                .andExpect(status().isUnprocessableContent())
                .andExpect(jsonPath("$.errors[0].field").value("processKey"))
                .andExpect(jsonPath("$.errors[0].code").value("UNKNOWN_PROCESS"));
    }
}
