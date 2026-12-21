package ro.civicdesk.caseservice.casefile;

import static org.hamcrest.Matchers.everyItem;
import static org.hamcrest.Matchers.hasItem;
import static org.hamcrest.Matchers.hasItems;
import static org.hamcrest.Matchers.not;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.request.RequestPostProcessor;



/** The back-office workflow end to end: Flowable process, case status, timeline and audit together. */
class WorkflowApiTests extends CaseTestSupport {

    private static final String URBANISM_DATA = """
            {"propertyAddress": "Str. Ștefan cel Mare 1, Suceava", "cadastralNumber": "12345",
             "landBookNumber": "67890", "surfaceSqm": 450, "purpose": "BUILD",
             "description": "Construire locuință P+1 cu garaj și împrejmuire."}
            """;
    private static final String TAX_DATA = """
            {"cnp": "1960101330011", "address": "Str. Mărăști 5, Suceava", "purpose": "NOTARY"}
            """;

    private final RequestPostProcessor clerk = staff("clerk.urbanism", "URBANISM", "CLERK");
    private final RequestPostProcessor otherClerk = staff("clerk.urbanism2", "URBANISM", "CLERK");
    private final RequestPostProcessor head = staff("head.urbanism", "URBANISM", "CLERK", "HEAD_OF_DEPARTMENT");
    private final RequestPostProcessor otherHead = staff("head.urbanism2", "URBANISM", "CLERK", "HEAD_OF_DEPARTMENT");
    private final RequestPostProcessor taxClerk = staff("clerk.taxe", "TAX", "CLERK");

    @Test
    void urbanismCertificateGoesThroughInfoRequestAndApproval() throws Exception {
        RequestPostProcessor citizen = user("citizen.wf1", "CITIZEN");
        UUID id = submit(citizen, "URBANISM_CERTIFICATE", URBANISM_DATA, "ID_CARD", "PROPERTY_DEED",
                "LAND_BOOK_EXTRACT", "SITE_PLAN");

        // Visible in the department queue, invisible to other departments.
        mockMvc.perform(get("/api/back-office/cases").param("scope", "UNASSIGNED").with(clerk))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[*].id", hasItem(id.toString())));
        mockMvc.perform(get("/api/back-office/cases/{id}", id).with(taxClerk))
                .andExpect(status().isNotFound());
        mockMvc.perform(get("/api/back-office/cases/{id}", id).with(clerk))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("IN_REVIEW"))
                .andExpect(jsonPath("$.slaState").value("ON_TRACK"))
                .andExpect(jsonPath("$.allowedActions").value(org.hamcrest.Matchers.contains("CLAIM")));

        // Work requires claiming first; then only the assignee can act.
        action(post("/api/back-office/cases/{id}/request-info", id), clerk, "{\"message\": \"x\"}")
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("NOT_ASSIGNED"));
        action(post("/api/back-office/cases/{id}/claim", id), clerk, null)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.assigneeName").value("Test clerk.urbanism"))
                .andExpect(jsonPath("$.allowedActions", hasItems("RELEASE", "REQUEST_INFO", "DECIDE")));
        action(post("/api/back-office/cases/{id}/claim", id), otherClerk, null)
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("ALREADY_ASSIGNED"));

        // NEEDS_INFO: the SLA clock stops and the citizen sees the question.
        action(post("/api/back-office/cases/{id}/request-info", id), clerk,
                "{\"message\": \"Vă rugăm atașați planul de situație semnat.\"}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("NEEDS_INFO"))
                .andExpect(jsonPath("$.slaState").value("PAUSED"));
        mockMvc.perform(get("/api/cases/{id}", id).with(citizen))
                .andExpect(jsonPath("$.status").value("NEEDS_INFO"))
                .andExpect(jsonPath("$.timeline[-1].type").value("INFO_REQUESTED"))
                .andExpect(jsonPath("$.timeline[-1].message").value("Vă rugăm atașați planul de situație semnat."));

        // The citizen answers; the case returns to the same clerk.
        action(post("/api/cases/{id}/info-response", id), citizen, "{\"message\": \"\"}")
                .andExpect(status().isUnprocessableContent())
                .andExpect(jsonPath("$.errors[0].field").value("message"));
        action(post("/api/cases/{id}/info-response", id), citizen, "{\"message\": \"Am atașat planul semnat.\"}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("IN_REVIEW"));
        mockMvc.perform(get("/api/back-office/cases").param("scope", "MINE").with(clerk))
                .andExpect(jsonPath("$.items[*].id", hasItem(id.toString())));
        // Moved to another department, the clerk no longer sees the case in their list.
        mockMvc.perform(get("/api/back-office/cases").param("scope", "MINE")
                        .with(staff("clerk.urbanism", "TAX", "CLERK")))
                .andExpect(jsonPath("$.items[*].id", not(hasItem(id.toString()))));

        // The clerk proposes; an ordinary clerk cannot approve, a head of department can.
        action(post("/api/back-office/cases/{id}/decision", id), clerk, "{\"decision\": \"APPROVE\"}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("PENDING_APPROVAL"))
                .andExpect(jsonPath("$.proposedDecision").value("APPROVE"));
        action(post("/api/back-office/cases/{id}/approval", id), otherClerk, "{\"decision\": \"CONFIRM\"}")
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/back-office/cases").param("scope", "APPROVALS").with(head))
                .andExpect(jsonPath("$.items[*].id", hasItem(id.toString())));
        action(post("/api/back-office/cases/{id}/approval", id), head, "{\"decision\": \"CONFIRM\"}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("APPROVED"))
                .andExpect(jsonPath("$.slaState").value("CLOSED"))
                .andExpect(jsonPath("$.allowedActions").isEmpty());

        // Citizen timeline hides internal steps; the back office sees them all.
        mockMvc.perform(get("/api/cases/{id}", id).with(citizen))
                .andExpect(jsonPath("$.status").value("APPROVED"))
                .andExpect(jsonPath("$.timeline[*].type", hasItems("INFO_REQUESTED", "INFO_PROVIDED", "APPROVED")))
                .andExpect(jsonPath("$.timeline[*].type", everyItem(not("ASSIGNED"))))
                .andExpect(jsonPath("$.timeline[*].type", everyItem(not("DECISION_PROPOSED"))));
        mockMvc.perform(get("/api/back-office/cases/{id}", id).with(clerk))
                .andExpect(jsonPath("$.timeline[*].type", hasItems("ASSIGNED", "DECISION_PROPOSED", "APPROVED")));

        // Every step is in the audit log and the hash chain is intact.
        mockMvc.perform(get("/api/admin/audit").param("entityType", "CASE").param("entityId", id.toString())
                        .with(user("admin", "ADMIN")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[*].action", hasItems("CASE_SUBMITTED", "CASE_ASSIGNED",
                        "CASE_INFO_REQUESTED", "CASE_INFO_PROVIDED", "CASE_DECISION_PROPOSED", "CASE_APPROVED")))
                .andExpect(jsonPath("$.items[0].actorName").value("Test head.urbanism"));
        mockMvc.perform(get("/api/admin/audit/verify").with(user("admin", "ADMIN")))
                .andExpect(jsonPath("$.valid").value(true));
    }

    @Test
    void headCannotApproveTheirOwnProposalAndCanReturnIt() throws Exception {
        UUID id = submit(user("citizen.wf2", "CITIZEN"), "URBANISM_CERTIFICATE", URBANISM_DATA, "ID_CARD",
                "PROPERTY_DEED", "LAND_BOOK_EXTRACT", "SITE_PLAN");

        // The head also works as a clerk here and proposes a decision...
        action(post("/api/back-office/cases/{id}/claim", id), head, null).andExpect(status().isOk());
        action(post("/api/back-office/cases/{id}/decision", id), head, "{\"decision\": \"APPROVE\"}")
                .andExpect(jsonPath("$.status").value("PENDING_APPROVAL"))
                .andExpect(jsonPath("$.allowedActions").isEmpty());

        // ...so the four-eyes rule stops them from approving it.
        action(post("/api/back-office/cases/{id}/approval", id), head, "{\"decision\": \"CONFIRM\"}")
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("FOUR_EYES"));

        // Another head sends it back with a comment; it returns to the proposer.
        action(post("/api/back-office/cases/{id}/approval", id), otherHead, "{\"decision\": \"RETURN\"}")
                .andExpect(status().isUnprocessableContent());
        action(post("/api/back-office/cases/{id}/approval", id), otherHead,
                "{\"decision\": \"RETURN\", \"comment\": \"Verificați regimul juridic.\"}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("IN_REVIEW"))
                .andExpect(jsonPath("$.assigneeName").value("Test head.urbanism"));

        action(post("/api/back-office/cases/{id}/decision", id), head,
                "{\"decision\": \"REJECT\", \"reason\": \"Terenul se află în zonă protejată.\"}")
                .andExpect(jsonPath("$.status").value("PENDING_APPROVAL"));
        action(post("/api/back-office/cases/{id}/approval", id), otherHead, "{\"decision\": \"CONFIRM\"}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("REJECTED"));
    }

    @Test
    void taxCertificateIsDecidedByTheClerkAlone() throws Exception {
        RequestPostProcessor citizen = user("citizen.wf3", "CITIZEN");
        UUID id = submit(citizen, "TAX_CERTIFICATE", TAX_DATA, "ID_CARD");

        action(post("/api/back-office/cases/{id}/claim", id), clerk, null).andExpect(status().isNotFound());
        action(post("/api/back-office/cases/{id}/claim", id), taxClerk, null).andExpect(status().isOk());

        // A rejection must be explained to the citizen.
        action(post("/api/back-office/cases/{id}/decision", id), taxClerk, "{\"decision\": \"REJECT\"}")
                .andExpect(status().isUnprocessableContent())
                .andExpect(jsonPath("$.errors[0].field").value("message"));
        action(post("/api/back-office/cases/{id}/decision", id), taxClerk,
                "{\"decision\": \"REJECT\", \"reason\": \"Există datorii restante la impozitul pe clădiri.\"}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("REJECTED"));

        mockMvc.perform(get("/api/cases/{id}", id).with(citizen))
                .andExpect(jsonPath("$.status").value("REJECTED"))
                .andExpect(jsonPath("$.decisionReason").value("Există datorii restante la impozitul pe clădiri."));

        // Closed cases accept no more work.
        action(post("/api/back-office/cases/{id}/claim", id), taxClerk, null)
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("INVALID_TRANSITION"));
    }

    @Test
    void backOfficeIsForStaffOnly() throws Exception {
        mockMvc.perform(get("/api/back-office/cases").with(user("citizen.ion", "CITIZEN")))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/admin/audit").with(clerk))
                .andExpect(status().isForbidden());
    }
}
