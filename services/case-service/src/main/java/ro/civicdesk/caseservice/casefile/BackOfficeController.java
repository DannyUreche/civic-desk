package ro.civicdesk.caseservice.casefile;

import java.util.UUID;

import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import ro.civicdesk.caseservice.casefile.BackOfficeDtos.ApprovalRequest;
import ro.civicdesk.caseservice.casefile.BackOfficeDtos.CaseView;
import ro.civicdesk.caseservice.casefile.BackOfficeDtos.DecisionRequest;
import ro.civicdesk.caseservice.casefile.BackOfficeDtos.MessageRequest;
import ro.civicdesk.caseservice.casefile.BackOfficeDtos.QueueItem;
import ro.civicdesk.caseservice.casefile.BackOfficeDtos.Scope;
import ro.civicdesk.caseservice.casefile.CaseDtos.PageResponse;
import ro.civicdesk.caseservice.common.CurrentUser;

/**
 * Back-office API for clerks and heads of department (roles checked in SecurityConfig, department
 * and per-action rules in {@link BackOfficeService}). GET /{id} is also how document-service checks
 * that a clerk may read a case's documents.
 */
@RestController
@RequestMapping("/api/back-office/cases")
public class BackOfficeController {

    private final BackOfficeService service;

    public BackOfficeController(BackOfficeService service) {
        this.service = service;
    }

    @GetMapping
    public PageResponse<QueueItem> list(JwtAuthenticationToken auth,
            @RequestParam(defaultValue = "UNASSIGNED") Scope scope,
            @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "20") int size) {
        return service.list(CurrentUser.from(auth), scope, page, size);
    }

    @GetMapping("/{id}")
    public CaseView get(JwtAuthenticationToken auth, @PathVariable UUID id) {
        return service.get(CurrentUser.from(auth), id);
    }

    @PostMapping("/{id}/claim")
    public CaseView claim(JwtAuthenticationToken auth, @PathVariable UUID id) {
        return service.claim(CurrentUser.from(auth), id);
    }

    @PostMapping("/{id}/release")
    public CaseView release(JwtAuthenticationToken auth, @PathVariable UUID id) {
        return service.release(CurrentUser.from(auth), id);
    }

    @PostMapping("/{id}/request-info")
    public CaseView requestInfo(JwtAuthenticationToken auth, @PathVariable UUID id,
            @RequestBody MessageRequest request) {
        return service.requestInfo(CurrentUser.from(auth), id, request.message());
    }

    @PostMapping("/{id}/decision")
    public CaseView decide(JwtAuthenticationToken auth, @PathVariable UUID id, @RequestBody DecisionRequest request) {
        return service.decide(CurrentUser.from(auth), id, request.decision(), request.reason());
    }

    @PostMapping("/{id}/approval")
    public CaseView approve(JwtAuthenticationToken auth, @PathVariable UUID id, @RequestBody ApprovalRequest request) {
        return service.approve(CurrentUser.from(auth), id, request.decision(), request.comment());
    }
}
