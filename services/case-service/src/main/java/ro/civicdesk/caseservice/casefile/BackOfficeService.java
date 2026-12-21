package ro.civicdesk.caseservice.casefile;

import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import ro.civicdesk.caseservice.audit.Actor;
import ro.civicdesk.caseservice.casefile.BackOfficeDtos.Action;
import ro.civicdesk.caseservice.casefile.BackOfficeDtos.ApprovalDecision;
import ro.civicdesk.caseservice.casefile.BackOfficeDtos.CaseView;
import ro.civicdesk.caseservice.casefile.BackOfficeDtos.QueueItem;
import ro.civicdesk.caseservice.casefile.BackOfficeDtos.Scope;
import ro.civicdesk.caseservice.casefile.CaseDtos.PageResponse;
import ro.civicdesk.caseservice.casefile.CaseDtos.TimelineEntry;
import ro.civicdesk.caseservice.common.ApiExceptions.NotFoundException;
import ro.civicdesk.caseservice.common.ApiExceptions.ValidationException;
import ro.civicdesk.caseservice.common.CurrentUser;
import ro.civicdesk.caseservice.common.FieldError;
import ro.civicdesk.caseservice.common.LocalizedText;
import ro.civicdesk.caseservice.requesttype.RequestType;
import ro.civicdesk.caseservice.requesttype.RequestTypeRepository;
import tools.jackson.databind.json.JsonMapper;

/**
 * Back-office use cases. Clerks see only cases of their own departments (the {@code departments}
 * token claim); anything else answers 404. Each action changes the case, records history and
 * completes the Flowable task in one transaction (ADR 0008).
 */
@Service
public class BackOfficeService {

    static final String CLERK = "CLERK";
    static final String HEAD = "HEAD_OF_DEPARTMENT";

    private static final int MAX_PAGE_SIZE = 50;
    private static final Set<CaseStatus> SUBMITTED_STATES = EnumSet.complementOf(EnumSet.of(CaseStatus.DRAFT));

    private final CaseFileRepository cases;
    private final CaseEventRepository events;
    private final RequestTypeRepository requestTypes;
    private final CaseHistory history;
    private final CaseWorkflow workflow;
    private final JsonMapper jsonMapper;
    private final Clock clock;

    public BackOfficeService(CaseFileRepository cases, CaseEventRepository events, RequestTypeRepository requestTypes,
            CaseHistory history, CaseWorkflow workflow, JsonMapper jsonMapper, Clock clock) {
        this.cases = cases;
        this.events = events;
        this.requestTypes = requestTypes;
        this.history = history;
        this.workflow = workflow;
        this.jsonMapper = jsonMapper;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public PageResponse<QueueItem> list(CurrentUser user, Scope scope, int page, int size) {
        PageRequest byDueDate = PageRequest.of(Math.max(page, 0), Math.clamp(size, 1, MAX_PAGE_SIZE),
                Sort.by(Sort.Order.asc("slaDueAt"), Sort.Order.asc("submittedAt")));
        if (user.departments().isEmpty()) {
            return new PageResponse<>(List.of(), byDueDate.getPageNumber(), byDueDate.getPageSize(), 0, 0);
        }
        Page<CaseFile> result = switch (scope) {
            case UNASSIGNED -> cases.findForDepartments(user.departments(), Set.of(CaseStatus.IN_REVIEW), true,
                    byDueDate);
            case MINE -> cases.findByAssigneeIdAndDepartmentInAndStatusIn(user.id(), user.departments(),
                    Set.of(CaseStatus.IN_REVIEW, CaseStatus.NEEDS_INFO), byDueDate);
            case APPROVALS -> cases.findForDepartments(user.departments(), Set.of(CaseStatus.PENDING_APPROVAL),
                    false, byDueDate);
            case ALL -> cases.findForDepartments(user.departments(), SUBMITTED_STATES, false,
                    byDueDate.withSort(Sort.by(Sort.Order.desc("submittedAt"))));
        };
        Instant now = clock.instant();
        List<QueueItem> items = result.getContent().stream()
                .map(c -> new QueueItem(c.getId(), c.getRegistrationNumber(), c.getRequestTypeCode(),
                        nameOf(requestTypeOf(c)), c.getDepartment(), c.getStatus(), c.getApplicantName(),
                        c.getSubmittedAt(), c.getSlaDueAt(), SlaState.of(c, now), c.getAssigneeName()))
                .toList();
        return new PageResponse<>(items, result.getNumber(), result.getSize(), result.getTotalElements(),
                result.getTotalPages());
    }

    @Transactional(readOnly = true)
    public CaseView get(CurrentUser user, UUID caseId) {
        return view(user, departmentCase(user, caseId));
    }

    @Transactional
    public CaseView claim(CurrentUser user, UUID caseId) {
        requireRole(user, CLERK);
        CaseFile c = departmentCase(user, caseId);
        Instant now = clock.instant();
        c.assignTo(user.id(), user.fullName(), now);
        workflow.claimReview(c, user.id());
        history.record(c, CaseEvent.Type.ASSIGNED, c.getStatus(), Actor.of(user), user.fullName(), false, now);
        return saved(user, c);
    }

    @Transactional
    public CaseView release(CurrentUser user, UUID caseId) {
        CaseFile c = departmentCase(user, caseId);
        Instant now = clock.instant();
        c.release(user.id(), now);
        workflow.releaseReview(c);
        history.record(c, CaseEvent.Type.RELEASED, c.getStatus(), Actor.of(user), null, false, now);
        return saved(user, c);
    }

    /** The message is shown to the citizen, who answers through POST /api/cases/{id}/info-response. */
    @Transactional
    public CaseView requestInfo(CurrentUser user, UUID caseId, String message) {
        CaseFile c = departmentCase(user, caseId);
        String text = CaseService.requireMessage(message);
        Instant now = clock.instant();
        c.requestInfo(user.id(), now);
        history.record(c, CaseEvent.Type.INFO_REQUESTED, CaseStatus.IN_REVIEW, Actor.of(user), text, true, now);
        workflow.completeReview(c, "NEEDS_INFO", user.id());
        return saved(user, c);
    }

    /** A rejection must be explained: the reason is shown to the citizen. */
    @Transactional
    public CaseView decide(CurrentUser user, UUID caseId, CaseFile.Decision decision, String reason) {
        CaseFile c = departmentCase(user, caseId);
        if (decision == null) {
            throw new ValidationException(List.of(new FieldError("decision", "REQUIRED")));
        }
        String text = reason == null ? "" : reason.strip();
        if (decision == CaseFile.Decision.REJECT) {
            text = CaseService.requireMessage(text);
        } else if (text.length() > CaseService.MAX_MESSAGE_CHARS) {
            throw new ValidationException(List.of(new FieldError("reason", "TOO_LONG")));
        }
        Instant now = clock.instant();
        c.decide(user.id(), user.fullName(), decision, text.isEmpty() ? null : text, now);
        CaseEvent.Type event = switch (c.getStatus()) {
            case APPROVED -> CaseEvent.Type.APPROVED;
            case REJECTED -> CaseEvent.Type.REJECTED;
            default -> CaseEvent.Type.DECISION_PROPOSED;
        };
        if (event == CaseEvent.Type.DECISION_PROPOSED) {
            // Internal until a head confirms it: the citizen only sees the PENDING_APPROVAL status.
            history.record(c, event, CaseStatus.IN_REVIEW, Actor.of(user),
                    text.isEmpty() ? decision.name() : decision.name() + ": " + text, false, now);
        } else {
            history.record(c, event, CaseStatus.IN_REVIEW, Actor.of(user),
                    event == CaseEvent.Type.REJECTED ? text : null, true, now);
        }
        workflow.completeReview(c, decision.name(), user.id());
        return saved(user, c);
    }

    /** Heads of department confirm or return a clerk's proposal; never their own (four-eyes). */
    @Transactional
    public CaseView approve(CurrentUser user, UUID caseId, ApprovalDecision decision, String comment) {
        requireRole(user, HEAD);
        CaseFile c = departmentCase(user, caseId);
        if (decision == null) {
            throw new ValidationException(List.of(new FieldError("decision", "REQUIRED")));
        }
        Instant now = clock.instant();
        if (decision == ApprovalDecision.RETURN) {
            String text = CaseService.requireMessage(comment);
            c.returnForReview(user.id(), now);
            history.record(c, CaseEvent.Type.RETURNED_FOR_REVIEW, CaseStatus.PENDING_APPROVAL, Actor.of(user), text,
                    false, now);
        } else {
            c.confirmDecision(user.id(), now);
            CaseEvent.Type event = c.getStatus() == CaseStatus.APPROVED
                    ? CaseEvent.Type.APPROVED : CaseEvent.Type.REJECTED;
            String visibleMessage = c.getStatus() == CaseStatus.REJECTED ? c.getDecisionReason() : null;
            history.record(c, event, CaseStatus.PENDING_APPROVAL, Actor.of(user), visibleMessage, true, now);
        }
        workflow.completeApproval(c, decision.name());
        return saved(user, c);
    }

    private CaseView saved(CurrentUser user, CaseFile c) {
        return view(user, cases.saveAndFlush(c));
    }

    /** Someone else's department answers 404, not 403, so case ids cannot be probed. */
    private CaseFile departmentCase(CurrentUser user, UUID caseId) {
        return cases.findById(caseId)
                .filter(c -> c.getStatus() != CaseStatus.DRAFT && user.worksIn(c.getDepartment()))
                .orElseThrow(() -> new NotFoundException("Case " + caseId + " not found"));
    }

    private static void requireRole(CurrentUser user, String role) {
        if (!user.hasRole(role)) {
            throw new org.springframework.security.access.AccessDeniedException("Role " + role + " required");
        }
    }

    private List<Action> allowedActions(CurrentUser user, CaseFile c) {
        List<Action> actions = new ArrayList<>();
        switch (c.getStatus()) {
            case IN_REVIEW -> {
                if (c.getAssigneeId() == null && user.hasRole(CLERK)) {
                    actions.add(Action.CLAIM);
                }
                if (c.isAssignedTo(user.id())) {
                    actions.addAll(List.of(Action.RELEASE, Action.REQUEST_INFO, Action.DECIDE));
                }
            }
            case PENDING_APPROVAL -> {
                if (user.hasRole(HEAD) && !c.wasProposedBy(user.id())) {
                    actions.addAll(List.of(Action.CONFIRM, Action.RETURN));
                }
            }
            default -> {
                // waiting for the citizen, or closed: nothing to do
            }
        }
        return actions;
    }

    private CaseView view(CurrentUser user, CaseFile c) {
        List<TimelineEntry> timeline = events.findByCaseIdOrderByIdAsc(c.getId()).stream()
                .map(e -> new TimelineEntry(e.getEventType(), e.isVisibleToApplicant(), e.getFromStatus(),
                        e.getToStatus(), e.getActorName(), e.getMessage(), e.getCreatedAt()))
                .toList();
        return new CaseView(c.getId(), c.getRegistrationNumber(), c.getRequestTypeCode(), nameOf(requestTypeOf(c)),
                c.getDepartment(), c.getStatus(), c.getApplicantName(), c.getApplicantEmail(),
                jsonMapper.readTree(c.getFormData()), c.getFeeAmount(), c.getPaymentReference(), c.getPaidAt(),
                c.getSubmittedAt(), c.getSlaDueAt(), SlaState.of(c, clock.instant()), c.isRequiresApproval(),
                c.getAssigneeName(), c.getProposedByName(), c.getProposedDecision(), c.getDecisionReason(), timeline,
                allowedActions(user, c), c.getVersion());
    }

    private RequestType requestTypeOf(CaseFile c) {
        return requestTypes.findById(c.getRequestTypeCode()).orElseThrow();
    }

    private static LocalizedText nameOf(RequestType type) {
        return new LocalizedText(type.getNameRo(), type.getNameEn());
    }
}
