package ro.civicdesk.caseservice.transparency;

import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.util.List;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import ro.civicdesk.caseservice.common.PublicCache;
import ro.civicdesk.caseservice.transparency.AuditAnchors.Anchor;
import ro.civicdesk.caseservice.transparency.OpenDataService.MonthlyRequests;

/** Public transparency data (ADR 0031): open data on requests and the daily audit anchors. No login. */
@RestController
class TransparencyController {

    private static final MediaType CSV = new MediaType("text", "csv", StandardCharsets.UTF_8);

    private final OpenDataService openData;
    private final AuditAnchors anchors;
    private final PublicCache<List<MonthlyRequests>> monthly;

    TransparencyController(OpenDataService openData, AuditAnchors anchors, Clock clock,
            @Value("${civicdesk.public-cache-ttl}") Duration ttl) {
        this.openData = openData;
        this.anchors = anchors;
        this.monthly = new PublicCache<>(openData::monthly, ttl, clock);
    }

    @GetMapping("/api/public/open-data/requests.json")
    List<MonthlyRequests> requestsJson() {
        return monthly.get();
    }

    @GetMapping("/api/public/open-data/requests.csv")
    ResponseEntity<String> requestsCsv() {
        return ResponseEntity.ok()
                .contentType(CSV)
                .header(HttpHeaders.CONTENT_DISPOSITION,
                        ContentDisposition.attachment().filename("civicdesk-requests.csv").build().toString())
                .body(openData.csv(monthly.get()));
    }

    @GetMapping("/api/public/audit-anchors")
    List<Anchor> auditAnchors() {
        return anchors.published();
    }
}
