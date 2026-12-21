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
import org.springframework.transaction.support.TransactionTemplate;

import ro.civicdesk.caseservice.audit.Actor;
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

/** Citizen-side use cases: draft, pay, submit, answer an information request, list and view own cases. */
@Service
public class CaseService {

    private static final int MAX_FORM_DATA_CHARS = 50_000;
    private static final int MAX_PAGE_SIZE = 50;
    static final int MAX_MESSAGE_CHARS = 2000;

    private final CaseFileRepository cases;
    private final CaseEventRepository events;
    private final CaseHistory history;
    private final CaseWorkflow workflow;
    private final RequestTypeRepository requestTypes;
    private final RequestTypeService requestTypeService;
    private final FormDataValidator formDataValidator;
    private final DocumentClient documentClient;
    private final RegistrationNumberGenerator registrationNumbers;
    private final AccessCodeGenerator accessCodes;
    private final PasswordEncoder passwordEncoder;
    private final JsonMapper jsonMapper;
    private final Clock clock;
    private final TransactionTemplate transactions;
    private final TransactionTemplate reads;

    public CaseService(CaseFileRepository cases, CaseEventRepository events, CaseHistory history,
            CaseWorkflow workflow, RequestTypeRepository requestTypes,
            RequestTypeService requestTypeService, FormDataValidator formDataValidator, DocumentClient documentClient,
            RegistrationNumberGenerator registrationNumbers, AccessCodeGenerator accessCodes,
            PasswordEncoder passwordEncoder, JsonMapper jsonMapper, Clock clock, TransactionTemplate transactions) {
        this.cases = cases;
        this.events = events;
        this.history = history;
        this.workflow = workflow;
        this.requestTypes = requestTypes;
        this.requestTypeService = requestTypeService;
        this.formDataValidator = formDataValidator;
        this.documentClient = documentClient;
        this.registrationNumbers = registrationNumbers;
        this.accessCodes = accessCodes;
        this.passwordEncoder = passwordEncoder;
        this.jsonMapper = jsonMapper;
        this.clock = clock;
        this.transactions = transactions;
        this.reads = new TransactionTemplate(transactions.getTransactionManager());
        this.reads.setReadOnly(true);
    }

    @Transactional
    public CaseDetail createDraft(CurrentUser user, String requestTypeCode, JsonNode formData) {
        if (requestTypeCode == null || requestTypeCode.isBlank()) {
            throw new ValidationException(List.of(new FieldError("requestTypeCode", "REQUIRED")));
        }
        RequestType type = requestTypeService.getActiveEntity(requestTypeCode);
        Instant now = clock.instant();
        CaseFile draft = CaseFile.draft(type.getCode(), type.getDepartment(), type.getFeeAmount(),
                user.id(), user.fullName(), user.email(), toJson(formData), now);
        cases.save(draft);
        record(draft, CaseEvent.Type.CREATED, null, user, null, now);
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
        record(c, CaseEvent.Type.PAYMENT_COMPLETED, c.getStatus(), user,
                "Fee " + c.getFeeAmount() + " RON, reference " + reference, now);
        return toDetail(c, requestTypeOf(c));
    }

    /**
     * Validates everything, then assigns the registration number as the last database step
     * (keeps the counter row lock short, see ADR 0005). The calls to document-service and BCrypt run outside any
     * transaction, so a slow document-service does not hold database connections; the final transaction checks the
     * case again, as it may have changed meanwhile.
     */
    public SubmitResponse submit(CurrentUser user, UUID caseId) {
        Draft draft = reads.execute(tx -> {
            CaseFile c = ownCase(user, caseId);
            if (c.getStatus() != CaseStatus.DRAFT) {
                throw new ConflictException("NOT_A_DRAFT", "The case was already submitted");
            }
            RequestType t = requestTypeOf(c);
            return new Draft(t, formErrors(c.getFormData(), t), c.requiresPayment() && !c.isPaid());
        });
        // Form errors and missing documents are reported in one answer.
        List<FieldError> errors = new ArrayList<>(draft.formErrors());
        errors.addAll(missingDocuments(draft.type(), caseId, user.accessToken()));
        if (!errors.isEmpty()) {
            throw new ValidationException(errors);
        }
        if (draft.unpaid()) {
            throw new ConflictException("PAYMENT_REQUIRED", "The fee must be paid before submission");
        }

        String accessCode = accessCodes.generate();
        String accessCodeHash = passwordEncoder.encode(accessCode);
        documentClient.lockCase(caseId, user.accessToken());

        return transactions.execute(tx -> {
            CaseFile c = ownCase(user, caseId);
            RequestType current = requestTypeOf(c);
            submittable(c, current);
            Instant now = clock.instant();
            Instant slaDueAt = now.plus(Duration.ofDays(current.getSlaDays()));
            String registrationNumber = registrationNumbers.next();
            c.submit(registrationNumber, accessCodeHash, slaDueAt, current.isRequiresApproval(), now);
            cases.saveAndFlush(c);
            record(c, CaseEvent.Type.SUBMITTED, CaseStatus.DRAFT, user, "Registration number " + registrationNumber, now);

            // Same transaction: if the process cannot start, the submission (and its number) rolls back.
            c.attachProcess(workflow.start(c, current));
            return new SubmitResponse(c.getId(), registrationNumber, accessCode, slaDueAt);
        });
    }

    private record Draft(RequestType type, List<FieldError> formErrors, boolean unpaid) {
    }

    private List<FieldError> formErrors(String formData, RequestType type) {
        return formDataValidator.validate(requestTypeService.formSchemaOf(type), jsonMapper.readTree(formData));
    }

    /** The checks again, in the final transaction: the draft may have changed during the calls to document-service. */
    private void submittable(CaseFile c, RequestType type) {
        if (c.getStatus() != CaseStatus.DRAFT) {
            throw new ConflictException("NOT_A_DRAFT", "The case was already submitted");
        }
        List<FieldError> errors = formErrors(c.getFormData(), type);
        if (!errors.isEmpty()) {
            throw new ValidationException(errors);
        }
        if (c.requiresPayment() && !c.isPaid()) {
            throw new ConflictException("PAYMENT_REQUIRED", "The fee must be paid before submission");
        }
    }

    /**
     * The citizen answers a NEEDS_INFO request: optional corrected form data, new documents already
     * uploaded to document-service, and a message. The case goes back to the same clerk.
     */
    public CaseDetail respondToInfoRequest(CurrentUser user, UUID caseId, String message, JsonNode formData) {
        // As in submit: the calls to document-service run outside any transaction.
        Answer answer = reads.execute(tx -> {
            CaseFile c = ownCase(user, caseId);
            if (c.getStatus() != CaseStatus.NEEDS_INFO) {
                throw new ConflictException("INVALID_TRANSITION", "The case is not waiting for information");
            }
            String checked = requireMessage(message);
            String data = formData != null && !formData.isNull() ? toJson(formData) : null;
            RequestType t = requestTypeOf(c);
            return new Answer(t, checked, data, formErrors(data != null ? data : c.getFormData(), t));
        });
        String text = answer.text();
        String newFormData = answer.formData();
        List<FieldError> errors = new ArrayList<>(answer.formErrors());
        errors.addAll(missingDocuments(answer.type(), caseId, user.accessToken()));
        if (!errors.isEmpty()) {
            throw new ValidationException(errors);
        }
        documentClient.lockCase(caseId, user.accessToken());

        return transactions.execute(tx -> {
            CaseFile c = ownCase(user, caseId);
            RequestType current = requestTypeOf(c);
            answerable(c, current, newFormData);
            Instant now = clock.instant();
            if (newFormData != null) {
                c.replaceFormData(newFormData, now);
            }
            c.provideInfo(now);
            record(c, CaseEvent.Type.INFO_PROVIDED, CaseStatus.NEEDS_INFO, user, text, now);
            workflow.completeProvideInfo(c);
            cases.saveAndFlush(c);
            return toDetail(c, current);
        });
    }

    private record Answer(RequestType type, String text, String formData, List<FieldError> formErrors) {
    }

    /** Throws unless the case waits for information and the answer (new form data, if any) is complete. */
    private void answerable(CaseFile c, RequestType type, String newFormData) {
        if (c.getStatus() != CaseStatus.NEEDS_INFO) {
            throw new ConflictException("INVALID_TRANSITION", "The case is not waiting for information");
        }
        List<FieldError> errors = formErrors(newFormData != null ? newFormData : c.getFormData(), type);
        if (!errors.isEmpty()) {
            throw new ValidationException(errors);
        }
    }

    /** Free-text messages between clerk and citizen: required, trimmed, bounded. */
    static String requireMessage(String message) {
        String text = message == null ? "" : message.strip();
        if (text.isEmpty()) {
            throw new ValidationException(List.of(new FieldError("message", "REQUIRED")));
        }
        if (text.length() > MAX_MESSAGE_CHARS) {
            throw new ValidationException(List.of(new FieldError("message", "TOO_LONG")));
        }
        return text;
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

    private void record(CaseFile c, CaseEvent.Type type, CaseStatus from, CurrentUser actor, String message,
            Instant at) {
        history.record(c, type, from, Actor.of(actor), message, true, at);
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
        // Internal steps (assignment, SLA breach) stay in the back office.
        List<TimelineEntry> timeline = events.findByCaseIdOrderByIdAsc(c.getId()).stream()
                .filter(CaseEvent::isVisibleToApplicant)
                .map(e -> new TimelineEntry(e.getEventType(), true, e.getFromStatus(), e.getToStatus(), e.getActorName(),
                        e.getMessage(), e.getCreatedAt()))
                .toList();
        return new CaseDetail(c.getId(), c.getRegistrationNumber(), c.getRequestTypeCode(), nameOf(type),
                c.getDepartment(), c.getStatus(), jsonMapper.readTree(c.getFormData()), c.getFeeAmount(),
                c.getPaymentReference(), c.getPaidAt(), c.getCreatedAt(), c.getSubmittedAt(), c.getSlaDueAt(),
                c.getStatus() == CaseStatus.REJECTED ? c.getDecisionReason() : null, timeline, c.getVersion());
    }
}
