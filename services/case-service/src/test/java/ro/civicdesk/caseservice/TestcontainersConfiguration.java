package ro.civicdesk.caseservice;

import java.time.Duration;

import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.annotation.Bean;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.rabbitmq.RabbitMQContainer;

/**
 * Starts throw-away PostgreSQL and RabbitMQ containers for tests; Spring Boot wires the datasource
 * and the AMQP connection to them automatically (@ServiceConnection). No manual infrastructure needed.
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

    @Bean
    @ServiceConnection
    RabbitMQContainer rabbitContainer() {
        return new RabbitMQContainer("rabbitmq:4.1-alpine")
                .withStartupTimeout(Duration.ofMinutes(3));
    }
}
