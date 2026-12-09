package ro.civicdesk.caseservice.outbox;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import tools.jackson.databind.json.JsonMapper;

/**
 * Writes an event to the outbox in the caller's transaction (ADR 0011): the event exists if and only
 * if the business change was committed. {@link OutboxPublisher} sends it to RabbitMQ later.
 */
@Component
public class OutboxWriter {

    private final JdbcClient jdbc;
    private final JsonMapper jsonMapper;
    private final Clock clock;

    public OutboxWriter(JdbcClient jdbc, JsonMapper jsonMapper, Clock clock) {
        this.jdbc = jdbc;
        this.jsonMapper = jsonMapper;
        this.clock = clock;
    }

    /**
     * @param eventType for example CASE_SUBMITTED; the routing key is derived from it
     * @param data      event-specific fields; eventId, eventType and occurredAt are added here
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public UUID append(String aggregateType, String aggregateId, String eventType, Map<String, ?> data) {
        UUID eventId = UUID.randomUUID();
        Instant occurredAt = clock.instant().truncatedTo(ChronoUnit.MICROS);
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("eventId", eventId.toString());
        payload.put("eventType", eventType);
        payload.put("occurredAt", occurredAt.toString());
        payload.putAll(data);

        jdbc.sql("""
                INSERT INTO outbox_event (id, aggregate_type, aggregate_id, event_type, routing_key, payload, occurred_at)
                VALUES (:id, :aggregateType, :aggregateId, :eventType, :routingKey, :payload, :occurredAt)
                """)
                .param("id", eventId)
                .param("aggregateType", aggregateType)
                .param("aggregateId", aggregateId)
                .param("eventType", eventType)
                .param("routingKey", routingKey(eventType))
                .param("payload", jsonMapper.writeValueAsString(payload))
                .param("occurredAt", Timestamp.from(occurredAt))
                .update();
        return eventId;
    }

    /** CASE_INFO_REQUESTED becomes case.info_requested, so consumers can bind to case.# or one event. */
    static String routingKey(String eventType) {
        int separator = eventType.indexOf('_');
        return separator < 0
                ? eventType.toLowerCase(java.util.Locale.ROOT)
                : eventType.substring(0, separator).toLowerCase(java.util.Locale.ROOT) + "."
                        + eventType.substring(separator + 1).toLowerCase(java.util.Locale.ROOT);
    }
}
