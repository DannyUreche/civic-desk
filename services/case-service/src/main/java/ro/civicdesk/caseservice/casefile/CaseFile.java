package ro.civicdesk.caseservice.casefile;

import java.math.BigDecimal;
import java.time.Duration;
import java.time.Instant;
import java.util.EnumSet;
import java.util.Set;
import java.util.UUID;

import org.hibernate.annotations.ColumnTransformer;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Version;

import ro.civicdesk.caseservice.common.ApiExceptions.ConflictException;

/**
 * A citizen's case ("dosar"). State changes go through methods that enforce the lifecycle,
 * so an invalid transition cannot be written by mistake from a service.
 */
@Entity
@Table(name = "civic_case")
public class CaseFile {

    /** Decisions a clerk can propose; with an approval step a head of department confirms them. */
    public enum Decision {
        APPROVE,
        REJECT
    }

    /** States in which the city hall is working on the case and the SLA clock runs. */
    static final Set<CaseStatus> OPEN = EnumSet.of(CaseStatus.SUBMITTED, CaseStatus.PRE_CHECK,
            CaseStatus.IN_REVIEW, CaseStatus.NEEDS_INFO, CaseStatus.PENDING_APPROVAL);

    @Id
    private UUID id;

    private String registrationNumber;
    private String requestTypeCode;
    private String department;

    @Enumerated(EnumType.STRING)
    private CaseStatus status;

    private String applicantId;
    private String applicantName;
    private String applicantEmail;

    @Column(columnDefinition = "jsonb")
    @ColumnTransformer(write = "?::jsonb")
    private String formData;

    private BigDecimal feeAmount;
    private String paymentReference;
    private Instant paidAt;
    private String accessCodeHash;
    private Instant slaDueAt;
    private Instant createdAt;
    private Instant submittedAt;
    private Instant updatedAt;

    private String processInstanceId;
    private boolean requiresApproval;
    private String assigneeId;
    private String assigneeName;
    private String proposedById;
    private String proposedByName;
    @Enumerated(EnumType.STRING)
    @Column(name = "proposed_decision")
    private Decision proposedDecision;
    private String decisionReason;
    private Instant slaPausedAt;
    private Instant slaBreachedAt;
    private Instant closedAt;

    @Version
    private long version;

    protected CaseFile() {
        // for JPA
    }

    public static CaseFile draft(String requestTypeCode, String department, BigDecimal fee,
            String applicantId, String applicantName, String applicantEmail, String formDataJson, Instant now) {
        CaseFile c = new CaseFile();
        c.id = UUID.randomUUID();
        c.requestTypeCode = requestTypeCode;
        c.department = department;
        c.status = CaseStatus.DRAFT;
        c.applicantId = applicantId;
        c.applicantName = applicantName;
        c.applicantEmail = applicantEmail;
        c.formData = formDataJson;
        c.feeAmount = fee;
        c.createdAt = now;
        c.updatedAt = now;
        return c;
    }

    public boolean isOwnedBy(String userId) {
        return applicantId.equals(userId);
    }

    public boolean requiresPayment() {
        return feeAmount.signum() > 0;
    }

    public boolean isPaid() {
        return paidAt != null;
    }

    void updateFormData(String formDataJson, Instant now) {
        requireDraft();
        this.formData = formDataJson;
        this.updatedAt = now;
    }

    void markPaid(String reference, Instant now) {
        requireDraft();
        if (!requiresPayment()) {
            throw new ConflictException("NO_FEE", "This request type has no fee");
        }
        if (isPaid()) {
            throw new ConflictException("ALREADY_PAID", "The fee was already paid");
        }
        this.paymentReference = reference;
        this.paidAt = now;
        this.updatedAt = now;
    }

    void submit(String registrationNumber, String accessCodeHash, Instant slaDueAt, boolean requiresApproval,
            Instant now) {
        requireDraft();
        if (requiresPayment() && !isPaid()) {
            throw new ConflictException("PAYMENT_REQUIRED", "The fee must be paid before submission");
        }
        this.registrationNumber = registrationNumber;
        this.accessCodeHash = accessCodeHash;
        this.slaDueAt = slaDueAt;
        this.requiresApproval = requiresApproval;
        this.status = CaseStatus.SUBMITTED;
        this.submittedAt = now;
        this.updatedAt = now;
    }

    void attachProcess(String processInstanceId) {
        this.processInstanceId = processInstanceId;
    }

    /** Automatic checks done (phase 5 adds the AI pre-check here): a clerk can pick the case up. */
    void completePreCheck(Instant now) {
        requireStatus(CaseStatus.SUBMITTED, CaseStatus.PRE_CHECK);
        moveTo(CaseStatus.IN_REVIEW, now);
    }

    void assignTo(String userId, String userName, Instant now) {
        requireStatus(CaseStatus.IN_REVIEW);
        if (assigneeId != null && !assigneeId.equals(userId)) {
            throw new ConflictException("ALREADY_ASSIGNED", "The case is already assigned to " + assigneeName);
        }
        this.assigneeId = userId;
        this.assigneeName = userName;
        this.updatedAt = now;
    }

    void release(String userId, Instant now) {
        requireStatus(CaseStatus.IN_REVIEW);
        requireAssignee(userId);
        this.assigneeId = null;
        this.assigneeName = null;
        this.updatedAt = now;
    }

    /** The legal term does not run while the city hall waits for the citizen (ADR 0010). */
    void requestInfo(String clerkId, Instant now) {
        requireStatus(CaseStatus.IN_REVIEW);
        requireAssignee(clerkId);
        this.slaPausedAt = now;
        moveTo(CaseStatus.NEEDS_INFO, now);
    }

    void replaceFormData(String formDataJson, Instant now) {
        requireStatus(CaseStatus.NEEDS_INFO);
        this.formData = formDataJson;
        this.updatedAt = now;
    }

    /** The citizen answered: the due date moves forward by the time the clock was paused. */
    void provideInfo(Instant now) {
        requireStatus(CaseStatus.NEEDS_INFO);
        if (slaPausedAt != null && slaDueAt != null) {
            this.slaDueAt = slaDueAt.plus(Duration.between(slaPausedAt, now));
        }
        this.slaPausedAt = null;
        moveTo(CaseStatus.IN_REVIEW, now);
    }

    /** The clerk's decision: final, or a proposal when the request type needs a head's approval. */
    void decide(String clerkId, String clerkName, Decision decision, String reason, Instant now) {
        requireStatus(CaseStatus.IN_REVIEW);
        requireAssignee(clerkId);
        this.proposedById = clerkId;
        this.proposedByName = clerkName;
        this.proposedDecision = decision;
        this.decisionReason = reason;
        if (requiresApproval) {
            moveTo(CaseStatus.PENDING_APPROVAL, now);
        } else {
            close(decision, now);
        }
    }

    /** Four-eyes principle: whoever proposed the decision cannot also approve it. */
    void confirmDecision(String headId, Instant now) {
        requireStatus(CaseStatus.PENDING_APPROVAL);
        requireOtherPerson(headId);
        close(proposedDecision, now);
    }

    void returnForReview(String headId, Instant now) {
        requireStatus(CaseStatus.PENDING_APPROVAL);
        requireOtherPerson(headId);
        this.proposedDecision = null;
        this.decisionReason = null;
        moveTo(CaseStatus.IN_REVIEW, now);
    }

    void markSlaBreached(Instant now) {
        if (!isOpen() || slaBreachedAt != null) {
            throw new ConflictException("INVALID_TRANSITION", "Only open cases can breach their SLA");
        }
        this.slaBreachedAt = now;
        this.updatedAt = now;
    }

    public boolean isOpen() {
        return OPEN.contains(status);
    }

    public boolean isAssignedTo(String userId) {
        return userId.equals(assigneeId);
    }

    public boolean wasProposedBy(String userId) {
        return userId.equals(proposedById);
    }

    private void close(Decision decision, Instant now) {
        this.closedAt = now;
        moveTo(decision == Decision.APPROVE ? CaseStatus.APPROVED : CaseStatus.REJECTED, now);
    }

    private void moveTo(CaseStatus next, Instant now) {
        this.status = next;
        this.updatedAt = now;
    }

    private void requireStatus(CaseStatus... allowed) {
        for (CaseStatus s : allowed) {
            if (status == s) {
                return;
            }
        }
        throw new ConflictException("INVALID_TRANSITION", "Not allowed while the case is " + status);
    }

    private void requireAssignee(String userId) {
        if (!isAssignedTo(userId)) {
            throw new ConflictException("NOT_ASSIGNED", "Claim the case before working on it");
        }
    }

    private void requireOtherPerson(String headId) {
        if (wasProposedBy(headId)) {
            throw new ConflictException("FOUR_EYES", "The decision must be approved by another person");
        }
    }

    private void requireDraft() {
        if (status != CaseStatus.DRAFT) {
            throw new ConflictException("NOT_A_DRAFT", "Only draft cases can be changed this way");
        }
    }

    public UUID getId() { return id; }
    public String getRegistrationNumber() { return registrationNumber; }
    public String getRequestTypeCode() { return requestTypeCode; }
    public String getDepartment() { return department; }
    public CaseStatus getStatus() { return status; }
    public String getApplicantId() { return applicantId; }
    public String getApplicantName() { return applicantName; }
    public String getApplicantEmail() { return applicantEmail; }
    public String getFormData() { return formData; }
    public BigDecimal getFeeAmount() { return feeAmount; }
    public String getPaymentReference() { return paymentReference; }
    public Instant getPaidAt() { return paidAt; }
    public String getAccessCodeHash() { return accessCodeHash; }
    public Instant getSlaDueAt() { return slaDueAt; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getSubmittedAt() { return submittedAt; }
    public Instant getUpdatedAt() { return updatedAt; }
    public long getVersion() { return version; }
    public String getProcessInstanceId() { return processInstanceId; }
    public boolean isRequiresApproval() { return requiresApproval; }
    public String getAssigneeId() { return assigneeId; }
    public String getAssigneeName() { return assigneeName; }
    public String getProposedById() { return proposedById; }
    public String getProposedByName() { return proposedByName; }
    public Decision getProposedDecision() { return proposedDecision; }
    public String getDecisionReason() { return decisionReason; }
    public Instant getSlaPausedAt() { return slaPausedAt; }
    public Instant getSlaBreachedAt() { return slaBreachedAt; }
    public Instant getClosedAt() { return closedAt; }
}
