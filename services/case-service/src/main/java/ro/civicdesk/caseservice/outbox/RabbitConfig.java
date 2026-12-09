package ro.civicdesk.caseservice.outbox;

import org.springframework.amqp.core.TopicExchange;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * case-service only owns the exchange; each consumer declares and binds its own queue (ADR 0011).
 * Declared by Spring AMQP's RabbitAdmin on the first connection.
 */
@Configuration
public class RabbitConfig {

    public static final String EXCHANGE = "civicdesk.events";

    @Bean
    TopicExchange civicdeskEvents() {
        return new TopicExchange(EXCHANGE, true, false);
    }
}
