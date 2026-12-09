package ro.civicdesk.caseservice.audit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.Map;
import java.util.Set;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.IllegalTransactionStateException;
import org.springframework.transaction.support.TransactionTemplate;

import ro.civicdesk.caseservice.IntegrationTest;

class AuditLogTests extends IntegrationTest {

    private static final Actor ADMIN = new Actor("sub-admin", "Test admin", Set.of("ADMIN"));

    @Autowired
    private AuditLog auditLog;

    @Autowired
    private JdbcClient jdbc;

    @Autowired
    private TransactionTemplate tx;

    @Test
    void entriesAreChainedByHash() {
        long id = append("TEST_CHAIN", Map.of("note", "first"));
        long next = append("TEST_CHAIN", Map.of("note", "second"));

        String hash = jdbc.sql("SELECT hash FROM audit_log WHERE id = :id").param("id", id).query(String.class).single();
        String prev = jdbc.sql("SELECT prev_hash FROM audit_log WHERE id = :id").param("id", next)
                .query(String.class).single();
        assertThat(prev).isEqualTo(hash);
        assertThat(auditLog.verify().valid()).isTrue();
    }

    @Test
    void theDatabaseRejectsChangesAndDeletes() {
        long id = append("TEST_IMMUTABLE", Map.of("note", "keep me"));

        assertThatThrownBy(() -> jdbc.sql("UPDATE audit_log SET actor_name = 'Mallory' WHERE id = :id")
                .param("id", id).update())
                .isInstanceOf(DataAccessException.class)
                .rootCause().hasMessageContaining("audit_log is append-only: UPDATE is not allowed");
        assertThatThrownBy(() -> jdbc.sql("DELETE FROM audit_log WHERE id = :id").param("id", id).update())
                .isInstanceOf(DataAccessException.class);
    }

    @Test
    void verificationFindsTheFirstTamperedRow() {
        long id = append("TEST_TAMPER", Map.of("amount", "50.00"));
        String original = jdbc.sql("SELECT details FROM audit_log WHERE id = :id").param("id", id)
                .query(String.class).single();

        // Someone with owner rights switches the trigger off and edits a row...
        tamper(id, "{\"amount\":\"0.00\"}");
        try {
            AuditLog.Verification result = auditLog.verify();
            assertThat(result.valid()).isFalse();
            assertThat(result.firstBrokenId()).isEqualTo(id);
        } finally {
            tamper(id, original); // other tests share this database
        }
        assertThat(auditLog.verify().valid()).isTrue();
    }

    @Test
    void appendingOutsideATransactionIsRefused() {
        assertThatThrownBy(() -> auditLog.append(ADMIN, "TEST", "TEST", "x", Map.of()))
                .isInstanceOf(IllegalTransactionStateException.class);
    }

    private long append(String action, Map<String, ?> details) {
        tx.executeWithoutResult(status -> auditLog.append(ADMIN, action, "TEST", "entity-1", details));
        return jdbc.sql("SELECT max(id) FROM audit_log").query(Long.class).single();
    }

    private void tamper(long id, String details) {
        tx.executeWithoutResult(status -> {
            jdbc.sql("ALTER TABLE audit_log DISABLE TRIGGER audit_log_append_only").update();
            jdbc.sql("UPDATE audit_log SET details = :details WHERE id = :id")
                    .param("details", details).param("id", id).update();
            jdbc.sql("ALTER TABLE audit_log ENABLE TRIGGER audit_log_append_only").update();
        });
    }
}
