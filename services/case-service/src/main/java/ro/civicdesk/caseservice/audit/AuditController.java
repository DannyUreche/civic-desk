package ro.civicdesk.caseservice.audit;

import java.time.LocalDate;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import ro.civicdesk.caseservice.transparency.AuditAnchors;

/** Read-only access to the audit trail for administrators (ADMIN role, see SecurityConfig). */
@RestController
@RequestMapping("/api/admin/audit")
public class AuditController {

    private final AuditLog auditLog;
    private final AuditAnchors anchors;

    public AuditController(AuditLog auditLog, AuditAnchors anchors) {
        this.auditLog = auditLog;
        this.anchors = anchors;
    }

    /** The chain and the published daily anchors (ADR 0031); valid only when both hold. */
    public record ChainVerification(boolean valid, long checkedEntries, Long firstBrokenId, LocalDate firstBrokenAnchor) {
    }

    @GetMapping
    public AuditLog.EntryPage list(@RequestParam(required = false) String entityType,
            @RequestParam(required = false) String entityId,
            @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "50") int size) {
        return auditLog.list(entityType, entityId, page, size);
    }

    @GetMapping("/verify")
    public ChainVerification verify() {
        AuditLog.Verification chain = auditLog.verify();
        LocalDate brokenAnchor = anchors.firstBrokenAnchor();
        return new ChainVerification(chain.valid() && brokenAnchor == null, chain.checkedEntries(),
                chain.firstBrokenId(), brokenAnchor);
    }
}
