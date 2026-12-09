package ro.civicdesk.caseservice.outbox;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import io.micrometer.tracing.Span;
import io.micrometer.tracing.Tracer;
import io.micrometer.tracing.propagation.Propagator;
import tools.jackson.databind.json.JsonMapper;

/**
 * Writes an event to the outbox in the caller's transaction (ADR 0011): the event exists if and only
 * if the business change was committed. {@link OutboxPublisher} sends it to RabbitMQ later.
 * The current trace context is stored with the event (ADR 0015), so consumers continue the same trace.
 */
@Component
public class OutboxWriter {

    /** W3C Trace Context header name, used for the outbox column and the AMQP message header. */
    public static final String TRACEPARENT = "traceparent";

    private final JdbcClient jdbc;
    private final JsonMapper jsonMapper;
    private final Clock clock;
    private final ObjectProvider<Tracer> tracer;
    private final ObjectProvider<Propagator> propagator;

    public OutboxWriter(JdbcClient jdbc, JsonMapper jsonMapper, Clock clock,
            ObjectProvider<Tracer> tracer, ObjectProvider<Propagator> propagator) {
        this.jdbc = jdbc;
        this.jsonMapper = jsonMapper;
        this.clock = clock;
        this.tracer = tracer;
        this.propagator = propagator;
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
                INSERT INTO outbox_event (id, aggregate_type, aggregate_id, event_type, routing_key, payload, occurred_at, trace_parent)
                VALUES (:id, :aggregateType, :aggregateId, :eventType, :routingKey, :payload, :occurredAt, :traceParent)
                """)
                .param("id", eventId)
                .param("aggregateType", aggregateType)
                .param("aggregateId", aggregateId)
                .param("eventType", eventType)
                .param("routingKey", routingKey(eventType))
                .param("payload", jsonMapper.writeValueAsString(payload))
                .param("occurredAt", Timestamp.from(occurredAt))
                .param("traceParent", currentTraceParent())
                .update();
        return eventId;
    }

    /** The W3C traceparent of the current span, or null when nothing is being traced. */
    private String currentTraceParent() {
        Tracer currentTracer = tracer.getIfAvailable();
        Propagator currentPropagator = propagator.getIfAvailable();
        Span span = currentTracer == null ? null : currentTracer.currentSpan();
        if (span == null || currentPropagator == null) {
            return null;
        }
        Map<String, String> carrier = new HashMap<>();
        currentPropagator.inject(span.context(), carrier, Map::put);
        return carrier.get(TRACEPARENT);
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
