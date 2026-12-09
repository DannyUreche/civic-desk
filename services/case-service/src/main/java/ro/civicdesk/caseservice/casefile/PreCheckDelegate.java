package ro.civicdesk.caseservice.casefile;

import java.time.Clock;
import java.time.Instant;
import java.util.UUID;

import org.flowable.engine.delegate.DelegateExecution;
import org.flowable.engine.delegate.JavaDelegate;
import org.springframework.stereotype.Component;

import ro.civicdesk.caseservice.audit.Actor;

/**
 * The "Pre-check" service task of the civicCase process. Today it only moves the case to IN_REVIEW;
 * phase 5 plugs the AI document pre-check in here. Runs inside the submit transaction.
 */
@Component("preCheckDelegate")
class PreCheckDelegate implements JavaDelegate {

    private final CaseFileRepository cases;
    private final CaseHistory history;
    private final Clock clock;

    PreCheckDelegate(CaseFileRepository cases, CaseHistory history, Clock clock) {
        this.cases = cases;
        this.history = history;
        this.clock = clock;
    }

    @Override
    public void execute(DelegateExecution execution) {
        UUID caseId = UUID.fromString((String) execution.getVariable("caseId"));
        CaseFile c = cases.findById(caseId).orElseThrow();
        CaseStatus from = c.getStatus();
        Instant now = clock.instant();
        c.completePreCheck(now);
        history.record(c, CaseEvent.Type.PRE_CHECK_COMPLETED, from, Actor.SYSTEM,
                "Automatic checks passed", true, now);
    }
}
