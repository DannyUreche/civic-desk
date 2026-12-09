package ro.civicdesk.caseservice.casefile;

import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import ro.civicdesk.caseservice.audit.Actor;

/**
 * Marks open cases that passed their legal processing time (ADR 0010). The scheduling itself is
 * switched on by {@code SchedulingConfig}; tests call {@link #markOverdueCases()} directly.
 */
@Component
public class SlaMonitor {

    private static final Logger log = LoggerFactory.getLogger(SlaMonitor.class);
    private static final int BATCH = 100;

    private final CaseFileRepository cases;
    private final CaseHistory history;
    private final Clock clock;

    SlaMonitor(CaseFileRepository cases, CaseHistory history, Clock clock) {
        this.cases = cases;
        this.history = history;
        this.clock = clock;
    }

    @Scheduled(fixedDelayString = "${civicdesk.sla.check-interval}", initialDelayString = "${civicdesk.sla.check-interval}")
    @Transactional
    public int markOverdueCases() {
        Instant now = clock.instant();
        List<UUID> overdue = cases.lockOverdue(now, BATCH);
        for (UUID id : overdue) {
            CaseFile c = cases.findById(id).orElseThrow();
            c.markSlaBreached(now);
            history.record(c, CaseEvent.Type.SLA_BREACHED, c.getStatus(), Actor.SYSTEM,
                    "Due " + c.getSlaDueAt(), false, now);
        }
        if (!overdue.isEmpty()) {
            log.warn("Marked {} case(s) as past their SLA", overdue.size());
        }
        return overdue.size();
    }
}
