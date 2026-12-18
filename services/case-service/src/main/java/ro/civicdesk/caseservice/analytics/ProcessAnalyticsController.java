package ro.civicdesk.caseservice.analytics;

import java.util.List;

import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import ro.civicdesk.caseservice.common.ApiExceptions.ValidationException;
import ro.civicdesk.caseservice.common.CurrentUser;
import ro.civicdesk.caseservice.common.FieldError;

/** Process analytics for heads of department (ADR 0032; role checked in SecurityConfig). */
@RestController
class ProcessAnalyticsController {

    private final ProcessAnalytics analytics;

    ProcessAnalyticsController(ProcessAnalytics analytics) {
        this.analytics = analytics;
    }

    @GetMapping("/api/back-office/analytics")
    ProcessAnalytics.Report report(JwtAuthenticationToken auth, @RequestParam(defaultValue = "90") int days) {
        if (!ProcessAnalytics.PERIODS.contains(days)) {
            throw new ValidationException(List.of(new FieldError("days", "INVALID_VALUE")));
        }
        return analytics.report(CurrentUser.from(auth), days);
    }
}
