package ro.civicdesk.caseservice.audit;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Read-only access to the audit trail for administrators (ADMIN role, see SecurityConfig). */
@RestController
@RequestMapping("/api/admin/audit")
public class AuditController {

    private final AuditLog auditLog;

    public AuditController(AuditLog auditLog) {
        this.auditLog = auditLog;
    }

    @GetMapping
    public AuditLog.EntryPage list(@RequestParam(required = false) String entityType,
            @RequestParam(required = false) String entityId,
            @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "50") int size) {
        return auditLog.list(entityType, entityId, page, size);
    }

    @GetMapping("/verify")
    public AuditLog.Verification verify() {
        return auditLog.verify();
    }
}
