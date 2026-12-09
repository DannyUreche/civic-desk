package ro.civicdesk.caseservice.casefile;

import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;

import org.springframework.stereotype.Component;

import ro.civicdesk.caseservice.audit.Actor;
import ro.civicdesk.caseservice.audit.AuditLog;

/**
 * Records one step of a case twice: in the case timeline (shown in the UI, partly to the citizen)
 * and in the tamper-evident audit log (ADR 0009). Always inside the business transaction.
 */
@Component
class CaseHistory {

    private final CaseEventRepository events;
    private final AuditLog auditLog;

    CaseHistory(CaseEventRepository events, AuditLog auditLog) {
        this.events = events;
        this.auditLog = auditLog;
    }

    void record(CaseFile c, CaseEvent.Type type, CaseStatus from, Actor actor, String message,
            boolean visibleToApplicant, Instant at) {
        events.save(new CaseEvent(c.getId(), type, from, c.getStatus(), actor.id(), actor.name(), message, at,
                visibleToApplicant));

        Map<String, Object> details = new LinkedHashMap<>();
        details.put("registrationNumber", c.getRegistrationNumber() == null ? "" : c.getRegistrationNumber());
        details.put("fromStatus", from == null ? "" : from.name());
        details.put("toStatus", c.getStatus().name());
        details.put("message", message == null ? "" : message);
        auditLog.append(actor, "CASE_" + type.name(), "CASE", c.getId().toString(), details);
    }
}
