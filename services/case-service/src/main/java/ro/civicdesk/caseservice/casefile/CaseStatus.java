package ro.civicdesk.caseservice.casefile;

/** Lifecycle of a case. DRAFT exists only before submission and has no registration number. */
public enum CaseStatus {
    DRAFT,
    SUBMITTED,
    PRE_CHECK,
    IN_REVIEW,
    NEEDS_INFO,
    PENDING_APPROVAL,
    APPROVED,
    REJECTED,
    ISSUED
}
