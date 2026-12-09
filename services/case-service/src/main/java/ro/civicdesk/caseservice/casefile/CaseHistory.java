package ro.civicdesk.caseservice.casefile;

import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;

import org.springframework.stereotype.Component;

import ro.civicdesk.caseservice.audit.Actor;
import ro.civicdesk.caseservice.audit.AuditLog;
import ro.civicdesk.caseservice.outbox.OutboxWriter;
import ro.civicdesk.caseservice.requesttype.RequestType;
import ro.civicdesk.caseservice.requesttype.RequestTypeRepository;

/**
 * Records one step of a case three times, always inside the business transaction: in the case
 * timeline (shown in the UI, partly to the citizen), in the tamper-evident audit log (ADR 0009) and
 * as an outbox event for other services (ADR 0011).
 */
@Component
class CaseHistory {

    private final CaseEventRepository events;
    private final AuditLog auditLog;
    private final OutboxWriter outbox;
    private final RequestTypeRepository requestTypes;

    CaseHistory(CaseEventRepository events, AuditLog auditLog, OutboxWriter outbox,
            RequestTypeRepository requestTypes) {
        this.events = events;
        this.auditLog = auditLog;
        this.outbox = outbox;
        this.requestTypes = requestTypes;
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

        outbox.append("CASE", c.getId().toString(), "CASE_" + type.name(),
                eventData(c, from, actor, message, visibleToApplicant));
    }

    /**
     * Self-contained payload, so consumers never need to call back. Internal messages (proposals,
     * notes) stay out: only text the citizen may read leaves the service.
     */
    private Map<String, Object> eventData(CaseFile c, CaseStatus from, Actor actor, String message,
            boolean visibleToApplicant) {
        RequestType type = requestTypes.findById(c.getRequestTypeCode()).orElseThrow();
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("caseId", c.getId().toString());
        data.put("registrationNumber", c.getRegistrationNumber());
        data.put("requestTypeCode", c.getRequestTypeCode());
        data.put("requestTypeName", Map.of("ro", type.getNameRo(), "en", type.getNameEn()));
        data.put("department", c.getDepartment());
        data.put("fromStatus", from == null ? null : from.name());
        data.put("status", c.getStatus().name());
        data.put("slaDueAt", c.getSlaDueAt() == null ? null : c.getSlaDueAt().toString());
        data.put("visibleToApplicant", visibleToApplicant);
        data.put("message", visibleToApplicant ? message : null);
        data.put("actor", Map.of("id", actor.id(), "name", actor.name()));
        data.put("applicant", nullable("id", c.getApplicantId(), "name", c.getApplicantName(),
                "email", c.getApplicantEmail()));
        data.put("assignee", c.getAssigneeId() == null ? null
                : Map.of("id", c.getAssigneeId(), "name", c.getAssigneeName()));
        return data;
    }

    /** Map.of rejects nulls; the applicant's email is optional in Keycloak. */
    private static Map<String, Object> nullable(Object... keyValues) {
        Map<String, Object> map = new LinkedHashMap<>();
        for (int i = 0; i < keyValues.length; i += 2) {
            map.put((String) keyValues[i], keyValues[i + 1]);
        }
        return map;
    }
}
