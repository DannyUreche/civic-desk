package ro.civicdesk.caseservice.casefile;

import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import jakarta.servlet.http.HttpServletRequest;

/** POST, not GET: the access code must not end up in URLs, browser history or proxy logs. */
@RestController
class PublicTrackingController {

    private final PublicTrackingService tracking;

    PublicTrackingController(PublicTrackingService tracking) {
        this.tracking = tracking;
    }

    @PostMapping("/api/public/cases/track")
    PublicTrackingService.PublicCaseStatus track(@RequestBody PublicTrackingService.TrackRequest request,
            HttpServletRequest http) {
        return tracking.track(request, http.getRemoteAddr());
    }
}
