package ro.civicdesk.caseservice.casefile;

import java.time.Instant;
import java.util.UUID;

import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

/** One entry in a case's timeline. Immutable: there are no setters. */
@Entity
@Table(name = "case_event")
public class CaseEvent {

    public enum Type {
        CREATED,
        PAYMENT_COMPLETED,
        SUBMITTED,
        PRE_CHECK_COMPLETED,
        ASSIGNED,
        RELEASED,
        INFO_REQUESTED,
        INFO_PROVIDED,
        DECISION_PROPOSED,
        APPROVED,
        REJECTED,
        RETURNED_FOR_REVIEW,
        SLA_BREACHED
    }

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    private UUID caseId;

    @Enumerated(EnumType.STRING)
    private Type eventType;

    @Enumerated(EnumType.STRING)
    private CaseStatus fromStatus;

    @Enumerated(EnumType.STRING)
    private CaseStatus toStatus;

    private String actorId;
    private String actorName;
    private String message;
    private Instant createdAt;
    private boolean visibleToApplicant;

    protected CaseEvent() {
        // for JPA
    }

    public CaseEvent(UUID caseId, Type eventType, CaseStatus fromStatus, CaseStatus toStatus,
            String actorId, String actorName, String message, Instant createdAt, boolean visibleToApplicant) {
        this.caseId = caseId;
        this.eventType = eventType;
        this.fromStatus = fromStatus;
        this.toStatus = toStatus;
        this.actorId = actorId;
        this.actorName = actorName;
        this.message = message;
        this.createdAt = createdAt;
        this.visibleToApplicant = visibleToApplicant;
    }

    public Long getId() { return id; }
    public UUID getCaseId() { return caseId; }
    public Type getEventType() { return eventType; }
    public CaseStatus getFromStatus() { return fromStatus; }
    public CaseStatus getToStatus() { return toStatus; }
    public String getActorId() { return actorId; }
    public String getActorName() { return actorName; }
    public String getMessage() { return message; }
    public Instant getCreatedAt() { return createdAt; }
    public boolean isVisibleToApplicant() { return visibleToApplicant; }
}
