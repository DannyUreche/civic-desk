package ro.civicdesk.caseservice.casefile;

import java.util.UUID;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

interface CaseFileRepository extends JpaRepository<CaseFile, UUID> {

    Page<CaseFile> findByApplicantIdOrderByCreatedAtDesc(String applicantId, Pageable pageable);
}
