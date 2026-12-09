package ro.civicdesk.caseservice.casefile;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import ro.civicdesk.caseservice.casefile.CaseDtos.CaseDetail;
import ro.civicdesk.caseservice.casefile.CaseDtos.CaseSummary;
import ro.civicdesk.caseservice.casefile.CaseDtos.PageResponse;
import ro.civicdesk.caseservice.casefile.CaseDtos.SubmitResponse;
import ro.civicdesk.caseservice.casefile.CaseDtos.TimelineEntry;
import ro.civicdesk.caseservice.common.ApiExceptions.ConflictException;
import ro.civicdesk.caseservice.common.ApiExceptions.NotFoundException;
import ro.civicdesk.caseservice.common.ApiExceptions.ValidationException;
import ro.civicdesk.caseservice.common.CurrentUser;
import ro.civicdesk.caseservice.common.FieldError;
import ro.civicdesk.caseservice.common.LocalizedText;
import ro.civicdesk.caseservice.document.DocumentClient;
import ro.civicdesk.caseservice.requesttype.RequestType;
import ro.civicdesk.caseservice.requesttype.RequestTypeRepository;
import ro.civicdesk.caseservice.requesttype.RequestTypeService;
import ro.civicdesk.caseservice.requesttype.schema.FormDataValidator;
import ro.civicdesk.caseservice.requesttype.schema.RequiredDocument;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Citizen-side use cases: draft, pay, submit, list and view own cases. */
@Service
public class CaseService {

    private static final int MAX_FORM_DATA_CHARS = 50_000;
    private static final int MAX_PAGE_SIZE = 50;

    private final CaseFileRepository cases;
    private final CaseEventRepository events;
    private final RequestTypeRepository requestTypes;
    private final RequestTypeService requestTypeService;
    private final FormDataValidator formDataValidator;
    private final DocumentClient documentClient;
    private final RegistrationNumberGenerator registrationNumbers;
    private final AccessCodeGenerator accessCodes;
    private final PasswordEncoder passwordEncoder;
    private final JsonMapper jsonMapper;
    private final Clock clock;

    public CaseService(CaseFileRepository cases, CaseEventRepository events, RequestTypeRepository requestTypes,
            RequestTypeService requestTypeService, FormDataValidator formDataValidator, DocumentClient documentClient,
            RegistrationNumberGenerator registrationNumbers, AccessCodeGenerator accessCodes,
            PasswordEncoder passwordEncoder, JsonMapper jsonMapper, Clock clock) {
        this.cases = cases;
        this.events = events;
        this.requestTypes = requestTypes;
        this.requestTypeService = requestTypeService;
        this.formDataValidator = formDataValidator;
        this.documentClient = documentClient;
        this.registrationNumbers = registrationNumbers;
        this.accessCodes = accessCodes;
        this.passwordEncoder = passwordEncoder;
        this.jsonMapper = jsonMapper;
        this.clock = clock;
    }

    @Transactional
    public CaseDetail createDraft(CurrentUser user, String requestTypeCode, JsonNode formData) {
        RequestType type = requestTypeService.getActiveEntity(requestTypeCode);
        Instant now = clock.instant();
        CaseFile draft = CaseFile.draft(type.getCode(), type.getDepartment(), type.getFeeAmount(),
                user.id(), user.fullName(), user.email(), toJson(formData), now);
        cases.save(draft);
        record(draft, CaseEvent.Type.CREATED, null, CaseStatus.DRAFT, user, null, now);
        return toDetail(draft, type);
    }

    @Transactional
    public CaseDetail updateFormData(CurrentUser user, UUID caseId, JsonNode formData) {
        CaseFile c = ownCase(user, caseId);
        c.updateFormData(toJson(formData), clock.instant());
        return toDetail(c, requestTypeOf(c));
    }

    @Transactional
    public CaseDetail pay(CurrentUser user, UUID caseId, boolean simulateDecline) {
        CaseFile c = ownCase(user, caseId);
        if (simulateDecline) {
            throw new ConflictException("PAYMENT_DECLINED", "The (simulated) payment was declined");
        }
        Instant now = clock.instant();
        String reference = "SIM-" + HexFormat.of().formatHex(UUID.randomUUID().toString().getBytes(), 0, 6).toUpperCase();
        c.markPaid(reference, now);
        record(c, CaseEvent.Type.PAYMENT_COMPLETED, c.getStatus(), c.getStatus(), user,
                "Fee " + c.getFeeAmount() + " RON, reference " + reference, now);
        return toDetail(c, requestTypeOf(c));
    }

    /**
     * Validates everything, then assigns the registration number as the last database step
     * (keeps the counter row lock short, see ADR 0005).
     */
    @Transactional
    public SubmitResponse submit(CurrentUser user, UUID caseId) {
        CaseFile c = ownCase(user, caseId);
        if (c.getStatus() != CaseStatus.DRAFT) {
            throw new ConflictException("NOT_A_DRAFT", "The case was already submitted");
        }
        RequestType type = requestTypeOf(c);

        List<FieldError> errors = new ArrayList<>(
                formDataValidator.validate(requestTypeService.formSchemaOf(type), jsonMapper.readTree(c.getFormData())));
        errors.addAll(missingDocuments(type, c.getId(), user.accessToken()));
        if (!errors.isEmpty()) {
            throw new ValidationException(errors);
        }
        if (c.requiresPayment() && !c.isPaid()) {
            throw new ConflictException("PAYMENT_REQUIRED", "The fee must be paid before submission");
        }

        Instant now = clock.instant();
        String accessCode = accessCodes.generate();
        Instant slaDueAt = now.plus(Duration.ofDays(type.getSlaDays()));
        String registrationNumber = registrationNumbers.next();
        c.submit(registrationNumber, passwordEncoder.encode(accessCode), slaDueAt, now);
        cases.saveAndFlush(c);
        record(c, CaseEvent.Type.SUBMITTED, CaseStatus.DRAFT, CaseStatus.SUBMITTED, user,
                "Registration number " + registrationNumber, now);

        // Last step: if it fails the whole submission rolls back, number included.
        documentClient.lockCase(c.getId(), user.accessToken());
        return new SubmitResponse(c.getId(), registrationNumber, accessCode, slaDueAt);
    }

    @Transactional(readOnly = true)
    public PageResponse<CaseSummary> listMine(CurrentUser user, int page, int size) {
        int safeSize = Math.clamp(size, 1, MAX_PAGE_SIZE);
        Page<CaseFile> result = cases.findByApplicantIdOrderByCreatedAtDesc(user.id(),
                PageRequest.of(Math.max(page, 0), safeSize));
        List<CaseSummary> items = result.getContent().stream().map(c -> {
            RequestType type = requestTypeOf(c);
            return new CaseSummary(c.getId(), c.getRegistrationNumber(), c.getRequestTypeCode(), nameOf(type),
                    c.getStatus(), c.getCreatedAt(), c.getSubmittedAt(), c.getSlaDueAt());
        }).toList();
        return new PageResponse<>(items, result.getNumber(), result.getSize(), result.getTotalElements(),
                result.getTotalPages());
    }

    @Transactional(readOnly = true)
    public CaseDetail getMine(CurrentUser user, UUID caseId) {
        CaseFile c = ownCase(user, caseId);
        return toDetail(c, requestTypeOf(c));
    }

    private List<FieldError> missingDocuments(RequestType type, UUID caseId, String accessToken) {
        List<RequiredDocument> required = requestTypeService.requiredDocumentsOf(type);
        if (required.stream().noneMatch(RequiredDocument::required)) {
            return List.of();
        }
        Set<String> uploaded = documentClient.listForCase(caseId, accessToken).stream()
                .map(DocumentClient.DocumentInfo::documentType)
                .collect(Collectors.toSet());
        return required.stream()
                .filter(RequiredDocument::required)
                .filter(doc -> !uploaded.contains(doc.code()))
                .map(doc -> new FieldError("documents." + doc.code(), "MISSING_DOCUMENT"))
                .toList();
    }

    /** Someone else's case answers 404, not 403, so case ids cannot be probed. */
    private CaseFile ownCase(CurrentUser user, UUID caseId) {
        return cases.findById(caseId)
                .filter(c -> c.isOwnedBy(user.id()))
                .orElseThrow(() -> new NotFoundException("Case " + caseId + " not found"));
    }

    private RequestType requestTypeOf(CaseFile c) {
        return requestTypes.findById(c.getRequestTypeCode()).orElseThrow();
    }

    private void record(CaseFile c, CaseEvent.Type type, CaseStatus from, CaseStatus to, CurrentUser actor,
            String message, Instant at) {
        events.save(new CaseEvent(c.getId(), type, from, to, actor.id(), actor.fullName(), message, at));
    }

    private String toJson(JsonNode formData) {
        JsonNode data = formData == null || formData.isNull() ? jsonMapper.createObjectNode() : formData;
        if (!data.isObject()) {
            throw new ValidationException(List.of(new FieldError("formData", "NOT_AN_OBJECT")));
        }
        String json = jsonMapper.writeValueAsString(data);
        if (json.length() > MAX_FORM_DATA_CHARS) {
            throw new ValidationException(List.of(new FieldError("formData", "TOO_LARGE")));
        }
        return json;
    }

    private static LocalizedText nameOf(RequestType type) {
        return new LocalizedText(type.getNameRo(), type.getNameEn());
    }

    private CaseDetail toDetail(CaseFile c, RequestType type) {
        List<TimelineEntry> timeline = events.findByCaseIdOrderByIdAsc(c.getId()).stream()
                .map(e -> new TimelineEntry(e.getEventType(), e.getFromStatus(), e.getToStatus(), e.getActorName(),
                        e.getMessage(), e.getCreatedAt()))
                .toList();
        return new CaseDetail(c.getId(), c.getRegistrationNumber(), c.getRequestTypeCode(), nameOf(type),
                c.getDepartment(), c.getStatus(), jsonMapper.readTree(c.getFormData()), c.getFeeAmount(),
                c.getPaymentReference(), c.getPaidAt(), c.getCreatedAt(), c.getSubmittedAt(), c.getSlaDueAt(),
                timeline, c.getVersion());
    }
}
