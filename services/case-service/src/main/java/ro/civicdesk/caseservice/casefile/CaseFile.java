package ro.civicdesk.caseservice.casefile;

import java.math.BigDecimal;
import java.time.Instant;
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

    void submit(String registrationNumber, String accessCodeHash, Instant slaDueAt, Instant now) {
        requireDraft();
        if (requiresPayment() && !isPaid()) {
            throw new ConflictException("PAYMENT_REQUIRED", "The fee must be paid before submission");
        }
        this.registrationNumber = registrationNumber;
        this.accessCodeHash = accessCodeHash;
        this.slaDueAt = slaDueAt;
        this.status = CaseStatus.SUBMITTED;
        this.submittedAt = now;
        this.updatedAt = now;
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
}
