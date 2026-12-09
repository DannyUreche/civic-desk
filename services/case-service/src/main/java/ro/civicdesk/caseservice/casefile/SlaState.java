package ro.civicdesk.caseservice.casefile;

import java.time.Duration;
import java.time.Instant;

/** How a case stands against its legal processing time (ADR 0010). Derived, never stored. */
public enum SlaState {
    ON_TRACK,
    DUE_SOON,
    OVERDUE,
    PAUSED,
    CLOSED;

    /** Less than this share of the total time left counts as "due soon". */
    private static final double DUE_SOON_SHARE = 0.2;

    static SlaState of(CaseFile c, Instant now) {
        if (!c.isOpen() || c.getSlaDueAt() == null) {
            return CLOSED;
        }
        if (c.getSlaPausedAt() != null) {
            return PAUSED;
        }
        if (c.getSlaBreachedAt() != null || now.isAfter(c.getSlaDueAt())) {
            return OVERDUE;
        }
        Duration total = Duration.between(c.getSubmittedAt(), c.getSlaDueAt());
        Duration left = Duration.between(now, c.getSlaDueAt());
        return left.toMillis() < total.toMillis() * DUE_SOON_SHARE ? DUE_SOON : ON_TRACK;
    }
}
