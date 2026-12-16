package ro.civicdesk.caseservice.casefile;

import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import ro.civicdesk.caseservice.casefile.AccountDataService.CaseExport;
import ro.civicdesk.caseservice.casefile.AccountDataService.ErasureResult;
import ro.civicdesk.caseservice.common.CurrentUser;

/** The caller's own data: a copy (right of access) and erasure (ADR 0023). Any signed-in user. */
@RestController
@RequestMapping("/api/me")
class AccountDataController {

    private final AccountDataService service;

    AccountDataController(AccountDataService service) {
        this.service = service;
    }

    @GetMapping("/export")
    CaseExport export(JwtAuthenticationToken auth) {
        return service.export(CurrentUser.from(auth));
    }

    @PostMapping("/erasure")
    ErasureResult erase(JwtAuthenticationToken auth) {
        return service.erase(CurrentUser.from(auth));
    }
}
