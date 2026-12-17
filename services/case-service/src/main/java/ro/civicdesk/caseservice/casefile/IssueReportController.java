package ro.civicdesk.caseservice.casefile;

import java.util.List;
import java.util.UUID;

import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import ro.civicdesk.caseservice.casefile.IssueReportService.NearbyIssue;
import ro.civicdesk.caseservice.casefile.IssueReportService.StaffIssueContext;
import ro.civicdesk.caseservice.casefile.IssueReportService.SupportResult;
import ro.civicdesk.caseservice.common.CurrentUser;

/** Duplicate issue reports (ADR 0024): citizens under /api/cases, clerks under /api/back-office (SecurityConfig). */
@RestController
class IssueReportController {

    private final IssueReportService issues;
    private final BackOfficeService backOffice;

    IssueReportController(IssueReportService issues, BackOfficeService backOffice) {
        this.issues = issues;
        this.backOffice = backOffice;
    }

    @GetMapping("/api/cases/nearby-issues")
    List<NearbyIssue> nearby(JwtAuthenticationToken auth, @RequestParam double lat, @RequestParam double lng,
            @RequestParam String category) {
        return issues.nearby(CurrentUser.from(auth), lat, lng, category);
    }

    @PostMapping("/api/cases/{id}/support")
    SupportResult support(JwtAuthenticationToken auth, @PathVariable UUID id) {
        return issues.support(CurrentUser.from(auth), id);
    }

    @GetMapping("/api/back-office/cases/{id}/nearby-issues")
    StaffIssueContext staffContext(JwtAuthenticationToken auth, @PathVariable UUID id) {
        backOffice.get(CurrentUser.from(auth), id); // 404 unless the case is in one of the clerk's departments
        return issues.staffContext(id);
    }
}
