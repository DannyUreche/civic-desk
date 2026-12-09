package ro.civicdesk.caseservice.requesttype;

import java.math.BigDecimal;
import java.time.Instant;

import org.hibernate.annotations.ColumnTransformer;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Version;

/**
 * A kind of request citizens can submit. The form and document list are stored as JSONB
 * and parsed by {@link RequestTypeService} (see ADR 0004).
 */
@Entity
@Table(name = "request_type")
public class RequestType {

    @Id
    private String code;

    private String nameRo;
    private String nameEn;
    private String descriptionRo;
    private String descriptionEn;
    private String department;
    private int slaDays;
    private BigDecimal feeAmount;
    private String processKey;
    private boolean requiresApproval;

    @Column(columnDefinition = "jsonb")
    @ColumnTransformer(write = "?::jsonb")
    private String formSchema;

    @Column(columnDefinition = "jsonb")
    @ColumnTransformer(write = "?::jsonb")
    private String requiredDocuments;

    private boolean active;
    private Instant createdAt;
    private Instant updatedAt;

    @Version
    private long version;

    protected RequestType() {
        // for JPA
    }

    public RequestType(String code, Instant now) {
        this.code = code;
        this.createdAt = now;
        this.updatedAt = now;
        this.active = true;
    }

    public String getCode() { return code; }
    public String getNameRo() { return nameRo; }
    public String getNameEn() { return nameEn; }
    public String getDescriptionRo() { return descriptionRo; }
    public String getDescriptionEn() { return descriptionEn; }
    public String getDepartment() { return department; }
    public int getSlaDays() { return slaDays; }
    public BigDecimal getFeeAmount() { return feeAmount; }
    public String getProcessKey() { return processKey; }
    public boolean isRequiresApproval() { return requiresApproval; }
    public String getFormSchema() { return formSchema; }
    public String getRequiredDocuments() { return requiredDocuments; }
    public boolean isActive() { return active; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }
    public long getVersion() { return version; }

    void update(RequestTypeRequest request, String formSchemaJson, String requiredDocumentsJson, Instant now) {
        this.nameRo = request.name().ro();
        this.nameEn = request.name().en();
        this.descriptionRo = request.description() == null ? "" : request.description().ro();
        this.descriptionEn = request.description() == null ? "" : request.description().en();
        this.department = request.department();
        this.slaDays = request.slaDays();
        this.feeAmount = request.fee();
        this.processKey = request.processKey();
        this.requiresApproval = request.requiresApproval();
        this.formSchema = formSchemaJson;
        this.requiredDocuments = requiredDocumentsJson;
        this.active = request.active();
        this.updatedAt = now;
    }
}
