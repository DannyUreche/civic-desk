package ro.civicdesk.caseservice.casefile;

import java.util.UUID;

import org.springframework.http.HttpStatus;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import ro.civicdesk.caseservice.casefile.CaseDtos.CaseDetail;
import ro.civicdesk.caseservice.casefile.CaseDtos.CaseSummary;
import ro.civicdesk.caseservice.casefile.CaseDtos.CreateCaseRequest;
import ro.civicdesk.caseservice.casefile.CaseDtos.InfoResponseRequest;
import ro.civicdesk.caseservice.casefile.CaseDtos.PageResponse;
import ro.civicdesk.caseservice.casefile.CaseDtos.PaymentRequest;
import ro.civicdesk.caseservice.casefile.CaseDtos.SubmitResponse;
import ro.civicdesk.caseservice.casefile.CaseDtos.UpdateFormDataRequest;
import ro.civicdesk.caseservice.common.CurrentUser;

/** Citizen API for their own cases. Requires the CITIZEN role (see SecurityConfig). */
@RestController
@RequestMapping("/api/cases")
public class CaseController {

    private final CaseService service;

    public CaseController(CaseService service) {
        this.service = service;
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public CaseDetail create(JwtAuthenticationToken auth, @RequestBody CreateCaseRequest request) {
        return service.createDraft(CurrentUser.from(auth), request.requestTypeCode(), request.formData());
    }

    @GetMapping
    public PageResponse<CaseSummary> listMine(JwtAuthenticationToken auth,
            @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "20") int size) {
        return service.listMine(CurrentUser.from(auth), page, size);
    }

    @GetMapping("/{id}")
    public CaseDetail get(JwtAuthenticationToken auth, @PathVariable UUID id) {
        return service.getMine(CurrentUser.from(auth), id);
    }

    @PutMapping("/{id}/form-data")
    public CaseDetail updateFormData(JwtAuthenticationToken auth, @PathVariable UUID id,
            @RequestBody UpdateFormDataRequest request) {
        return service.updateFormData(CurrentUser.from(auth), id, request.formData());
    }

    @PostMapping("/{id}/payment")
    public CaseDetail pay(JwtAuthenticationToken auth, @PathVariable UUID id, @RequestBody PaymentRequest request) {
        return service.pay(CurrentUser.from(auth), id, request.simulateDecline());
    }

    @PostMapping("/{id}/submit")
    public SubmitResponse submit(JwtAuthenticationToken auth, @PathVariable UUID id) {
        return service.submit(CurrentUser.from(auth), id);
    }

    @PostMapping("/{id}/info-response")
    public CaseDetail respondToInfoRequest(JwtAuthenticationToken auth, @PathVariable UUID id,
            @RequestBody InfoResponseRequest request) {
        return service.respondToInfoRequest(CurrentUser.from(auth), id, request.message(), request.formData());
    }
}
