package ro.civicdesk.caseservice.casefile;

import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import ro.civicdesk.caseservice.casefile.StatsService.DashboardStats;
import ro.civicdesk.caseservice.casefile.StatsService.PublicStats;
import ro.civicdesk.caseservice.common.CurrentUser;

/** Public totals for the home page and the clerk's dashboard (roles checked in SecurityConfig). */
@RestController
class StatsController {

    private final StatsService stats;

    StatsController(StatsService stats) {
        this.stats = stats;
    }

    @GetMapping("/api/public/stats")
    PublicStats publicStats() {
        return stats.publicStats();
    }

    @GetMapping("/api/back-office/stats")
    DashboardStats dashboard(JwtAuthenticationToken auth) {
        return stats.dashboard(CurrentUser.from(auth));
    }
}
