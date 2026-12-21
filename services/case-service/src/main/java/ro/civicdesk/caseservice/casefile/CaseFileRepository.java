package ro.civicdesk.caseservice.casefile;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.UUID;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

interface CaseFileRepository extends JpaRepository<CaseFile, UUID> {

    Page<CaseFile> findByApplicantIdOrderByCreatedAtDesc(String applicantId, Pageable pageable);

    java.util.Optional<CaseFile> findByRegistrationNumber(String registrationNumber);

    /** Department queues; sorted by the caller (due date first for work lists). */
    @Query("""
            SELECT c FROM CaseFile c
            WHERE c.department IN :departments AND c.status IN :statuses
              AND (:unassignedOnly = false OR c.assigneeId IS NULL)
            """)
    Page<CaseFile> findForDepartments(@Param("departments") Collection<String> departments,
            @Param("statuses") Collection<CaseStatus> statuses, @Param("unassignedOnly") boolean unassignedOnly,
            Pageable pageable);

    /** The clerk's own cases, only in the departments the token carries now (a moved clerk loses the old ones). */
    Page<CaseFile> findByAssigneeIdAndDepartmentInAndStatusIn(String assigneeId, Collection<String> departments,
            Collection<CaseStatus> statuses, Pageable pageable);

    /**
     * Open cases past their due date that are not yet marked. SKIP LOCKED lets several service
     * instances run the SLA monitor without blocking each other or marking a case twice.
     */
    @Query(value = """
            SELECT id FROM civic_case
            WHERE status IN ('SUBMITTED', 'PRE_CHECK', 'IN_REVIEW', 'PENDING_APPROVAL')
              AND sla_breached_at IS NULL AND sla_paused_at IS NULL AND closed_at IS NULL
              AND sla_due_at < :now
            ORDER BY sla_due_at
            LIMIT :limit
            FOR UPDATE SKIP LOCKED
            """, nativeQuery = true)
    List<UUID> lockOverdue(@Param("now") Instant now, @Param("limit") int limit);
}
