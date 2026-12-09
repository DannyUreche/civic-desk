package ro.civicdesk.caseservice.casefile;

import java.time.Clock;
import java.time.Year;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * Issues gapless yearly numbers like CD-2026-000123 (see docs/adr/0005-registration-numbers.md).
 * Must run inside the transaction that submits the case, so a rollback also returns the number.
 */
@Component
public class RegistrationNumberGenerator {

    private final JdbcClient jdbc;
    private final Clock clock;

    public RegistrationNumberGenerator(JdbcClient jdbc, Clock clock) {
        this.jdbc = jdbc;
        this.clock = clock;
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public String next() {
        int year = Year.now(clock).getValue();
        long value = jdbc.sql("""
                INSERT INTO registration_counter (year, last_value) VALUES (:year, 1)
                ON CONFLICT (year) DO UPDATE SET last_value = registration_counter.last_value + 1
                RETURNING last_value
                """)
                .param("year", year)
                .query(Long.class)
                .single();
        return "CD-%d-%06d".formatted(year, value);
    }
}
