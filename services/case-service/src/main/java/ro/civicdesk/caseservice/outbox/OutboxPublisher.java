package ro.civicdesk.caseservice.outbox;

import java.nio.charset.StandardCharsets;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.util.List;
import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.core.MessageDeliveryMode;
import org.springframework.amqp.core.MessageProperties;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * Sends outbox rows to RabbitMQ (ADR 0011). Rows are locked with SKIP LOCKED, so several instances
 * can run it; a row is marked published only after the broker confirmed it (at-least-once delivery).
 * Published rows are deleted after the retention: their payload holds the applicant's name and e-mail.
 */
@Component
public class OutboxPublisher {

    private static final Logger log = LoggerFactory.getLogger(OutboxPublisher.class);
    private static final int BATCH = 50;
    private static final long CONFIRM_TIMEOUT_MS = 5_000;
    private static final int MAX_ERROR_CHARS = 1_000;

    private final JdbcClient jdbc;
    private final RabbitTemplate rabbit;
    private final Clock clock;
    private final Duration retention;

    public OutboxPublisher(JdbcClient jdbc, RabbitTemplate rabbit, Clock clock,
            @Value("${civicdesk.outbox.retention}") Duration retention) {
        this.jdbc = jdbc;
        this.rabbit = rabbit;
        this.clock = clock;
        this.retention = retention;
    }

    private record Pending(UUID id, String eventType, String routingKey, String payload, String traceParent) {
    }

    /** Returns how many events were published in this run. */
    @Scheduled(fixedDelayString = "${civicdesk.outbox.publish-interval}", initialDelayString = "${civicdesk.outbox.publish-interval}")
    @Transactional
    public int publishPending() {
        List<Pending> pending = jdbc.sql("""
                SELECT id, event_type, routing_key, payload, trace_parent FROM outbox_event
                WHERE published_at IS NULL
                ORDER BY occurred_at
                LIMIT :limit
                FOR UPDATE SKIP LOCKED
                """)
                .param("limit", BATCH)
                .query((rs, n) -> new Pending(rs.getObject("id", UUID.class), rs.getString("event_type"),
                        rs.getString("routing_key"), rs.getString("payload"), rs.getString("trace_parent")))
                .list();

        int published = 0;
        for (Pending event : pending) {
            try {
                send(event);
            } catch (RuntimeException ex) {
                // Broker down or not confirming: keep the row (and the order) for the next run.
                recordFailure(event.id(), ex);
                log.warn("Outbox: could not publish {} ({}); will retry", event.id(), ex.getMessage());
                break;
            }
            jdbc.sql("UPDATE outbox_event SET published_at = :now, attempts = attempts + 1, last_error = NULL WHERE id = :id")
                    .param("now", Timestamp.from(clock.instant()))
                    .param("id", event.id())
                    .update();
            published++;
        }
        return published;
    }

    /**
     * Deletes events published longer than the retention ago and returns how many. Unpublished rows stay,
     * however old: they still have to be delivered.
     */
    @Scheduled(fixedDelayString = "${civicdesk.outbox.purge-interval}", initialDelayString = "${civicdesk.outbox.purge-interval}")
    @Transactional
    public int purgePublished() {
        int deleted = jdbc.sql("DELETE FROM outbox_event WHERE published_at < :before")
                .param("before", Timestamp.from(clock.instant().minus(retention)))
                .update();
        if (deleted > 0) {
            log.info("Outbox: deleted {} events published before the retention of {}", deleted, retention);
        }
        return deleted;
    }

    private void send(Pending event) {
        MessageProperties properties = new MessageProperties();
        properties.setMessageId(event.id().toString());
        properties.setType(event.eventType());
        properties.setContentType(MessageProperties.CONTENT_TYPE_JSON);
        properties.setContentEncoding(StandardCharsets.UTF_8.name());
        properties.setDeliveryMode(MessageDeliveryMode.PERSISTENT);
        if (event.traceParent() != null) {
            // Consumers start their span as a child of the request that caused the event (ADR 0015).
            properties.setHeader(OutboxWriter.TRACEPARENT, event.traceParent());
        }
        Message message = new Message(event.payload().getBytes(StandardCharsets.UTF_8), properties);

        rabbit.invoke(operations -> {
            operations.send(RabbitConfig.EXCHANGE, event.routingKey(), message);
            operations.waitForConfirmsOrDie(CONFIRM_TIMEOUT_MS);
            return null;
        });
    }

    private void recordFailure(UUID id, RuntimeException ex) {
        String error = String.valueOf(ex.getMessage());
        jdbc.sql("UPDATE outbox_event SET attempts = attempts + 1, last_error = :error WHERE id = :id")
                .param("error", error.length() > MAX_ERROR_CHARS ? error.substring(0, MAX_ERROR_CHARS) : error)
                .param("id", id)
                .update();
    }
}
