package ro.civicdesk.caseservice.audit;

import java.util.Set;
import java.util.TreeSet;

import ro.civicdesk.caseservice.common.CurrentUser;

/** Who performed an audited action: a user from the token, or the system itself (scheduled jobs). */
public record Actor(String id, String name, Set<String> roles) {

    public static final Actor SYSTEM = new Actor("system", "CivicDesk", Set.of("SYSTEM"));

    public static Actor of(CurrentUser user) {
        return new Actor(user.id(), user.fullName(), user.roles());
    }

    /** Roles in a stable order, so the audited text (and its hash) does not depend on set ordering. */
    String rolesText() {
        return String.join(",", new TreeSet<>(roles));
    }
}
