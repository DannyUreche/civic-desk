package ro.civicdesk.caseservice;

import java.time.Duration;

import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.annotation.Bean;
import org.testcontainers.postgresql.PostgreSQLContainer;

/**
 * Starts a throw-away PostgreSQL in Docker for tests; Spring Boot wires the datasource to it
 * automatically (@ServiceConnection). No manually started database is needed.
 */
@TestConfiguration(proxyBeanMethods = false)
public class TestcontainersConfiguration {

    @Bean
    @ServiceConnection
    PostgreSQLContainer postgresContainer() {
        return new PostgreSQLContainer("postgres:17-alpine")
                .withDatabaseName("case_db")
                // Generous timeout: first start on a busy laptop can take over a minute.
                .withStartupTimeout(Duration.ofMinutes(3));
    }
}
