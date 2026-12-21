package ro.civicdesk.caseservice.casefile;

import java.time.Clock;
import java.time.Duration;
import java.util.List;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import ro.civicdesk.caseservice.casefile.StatsService.DashboardStats;
import ro.civicdesk.caseservice.casefile.StatsService.IssuePin;
import ro.civicdesk.caseservice.casefile.StatsService.PublicStats;
import ro.civicdesk.caseservice.common.CurrentUser;
import ro.civicdesk.caseservice.common.PublicCache;

/** Public totals and issue map for the home page, and the clerk's dashboard (roles checked in SecurityConfig). */
@RestController
class StatsController {

    private final StatsService stats;
    private final PublicCache<PublicStats> publicStats;
    private final PublicCache<List<IssuePin>> issueMap;

    StatsController(StatsService stats, Clock clock, @Value("${civicdesk.public-cache-ttl}") Duration ttl) {
        this.stats = stats;
        this.publicStats = new PublicCache<>(stats::publicStats, ttl, clock);
        this.issueMap = new PublicCache<>(stats::issueMap, ttl, clock);
    }

    @GetMapping("/api/public/stats")
    PublicStats publicStats() {
        return publicStats.get();
    }

    /** Reported issues for the public map (no personal data, see {@link IssuePin}). */
    @GetMapping("/api/public/issue-map")
    List<IssuePin> issueMap() {
        return issueMap.get();
    }

    @GetMapping("/api/back-office/stats")
    DashboardStats dashboard(JwtAuthenticationToken auth) {
        return stats.dashboard(CurrentUser.from(auth));
    }
}
