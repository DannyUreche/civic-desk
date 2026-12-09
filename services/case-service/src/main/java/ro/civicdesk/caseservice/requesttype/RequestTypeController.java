package ro.civicdesk.caseservice.requesttype;

import java.util.List;

import org.springframework.http.HttpStatus;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import ro.civicdesk.caseservice.audit.Actor;
import ro.civicdesk.caseservice.common.CurrentUser;

/**
 * Public catalog of services (no login) and admin management of request types.
 * Access rules are in SecurityConfig: /api/public/** is open, /api/admin/** needs ADMIN.
 */
@RestController
public class RequestTypeController {

    private final RequestTypeService service;

    public RequestTypeController(RequestTypeService service) {
        this.service = service;
    }

    @GetMapping("/api/public/request-types")
    public List<RequestTypeResponse> listActive() {
        return service.listActive();
    }

    @GetMapping("/api/public/request-types/{code}")
    public RequestTypeResponse getActive(@PathVariable String code) {
        return service.getActive(code);
    }

    @GetMapping("/api/admin/request-types")
    public List<RequestTypeResponse> listAll() {
        return service.listAll();
    }

    @PostMapping("/api/admin/request-types")
    @ResponseStatus(HttpStatus.CREATED)
    public RequestTypeResponse create(JwtAuthenticationToken auth, @RequestBody RequestTypeRequest request) {
        return service.create(Actor.of(CurrentUser.from(auth)), request);
    }

    @PutMapping("/api/admin/request-types/{code}")
    public RequestTypeResponse update(JwtAuthenticationToken auth, @PathVariable String code,
            @RequestBody RequestTypeRequest request) {
        return service.update(Actor.of(CurrentUser.from(auth)), code, request);
    }
}
