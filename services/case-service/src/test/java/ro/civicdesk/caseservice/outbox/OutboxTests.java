package ro.civicdesk.caseservice.outbox;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.nio.charset.StandardCharsets;
import java.sql.Timestamp;
import java.sql.Types;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.amqp.core.AmqpAdmin;
import org.springframework.amqp.core.Binding;
import org.springframework.amqp.core.BindingBuilder;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.core.Queue;
import org.springframework.amqp.core.TopicExchange;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.support.TransactionTemplate;

import com.jayway.jsonpath.JsonPath;

import io.micrometer.tracing.Span;
import io.micrometer.tracing.Tracer;

import ro.civicdesk.caseservice.IntegrationTest;

/** From a committed case change to a message on RabbitMQ, through the outbox (ADR 0011). */
class OutboxTests extends IntegrationTest {

    @Autowired
    private OutboxPublisher publisher;

    @Autowired
    private JdbcClient jdbc;

    @Autowired
    private RabbitTemplate rabbit;

    @Autowired
    private AmqpAdmin admin;

    @Autowired
    private OutboxWriter writer;

    @Autowired
    private Tracer tracer;

    @Autowired
    private TransactionTemplate transactions;

    @Test
    void caseEventsAreStoredWithTheChangeAndPublishedToTheExchange() throws Exception {
        // A consumer queue, as notification-service would declare it.
        Queue queue = new Queue("test.outbox." + UUID.randomUUID(), false, false, false);
        admin.declareQueue(queue);
        admin.declareBinding(BindingBuilder.bind(queue)
                .to(new TopicExchange(RabbitConfig.EXCHANGE)).with("case.#"));

        String created = mockMvc.perform(post("/api/cases").with(user("citizen.outbox", "CITIZEN"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"requestTypeCode\": \"TAX_CERTIFICATE\", \"formData\": {}}"))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        String caseId = JsonPath.read(created, "$.id");

        // Written in the same transaction as the case: pending until the publisher runs.
        assertThat(pendingFor(caseId)).isEqualTo(1);

        // Events of earlier tests may be queued before ours: publish batches until ours is out.
        for (int run = 0; run < 100 && pendingFor(caseId) > 0; run++) {
            assertThat(publisher.publishPending()).isPositive();
        }
        assertThat(pendingFor(caseId)).isZero();

        Message message = receiveFor(queue.getName(), caseId);
        String body = new String(message.getBody(), StandardCharsets.UTF_8);
        assertThat(message.getMessageProperties().getReceivedRoutingKey()).isEqualTo("case.created");
        assertThat(message.getMessageProperties().getMessageId()).isEqualTo(JsonPath.read(body, "$.eventId"));
        assertThat((String) JsonPath.read(body, "$.eventType")).isEqualTo("CASE_CREATED");
        assertThat((String) JsonPath.read(body, "$.applicant.email")).isEqualTo("citizen.outbox@example.ro");
        assertThat((String) JsonPath.read(body, "$.requestTypeName.ro")).isEqualTo("Certificat de atestare fiscală");
        admin.deleteQueue(queue.getName());
    }

    @Test
    void publishedEventsAreDeletedAfterTheRetention() {
        // Events carry the applicant's name and e-mail address; once delivered, the row has no use left.
        Instant now = Instant.now();
        UUID old = insertEvent(now.minus(Duration.ofDays(30)), now.minus(Duration.ofDays(8)));
        UUID recent = insertEvent(now.minus(Duration.ofDays(1)), now.minus(Duration.ofDays(1)));
        UUID unpublished = insertEvent(now.minus(Duration.ofDays(30)), null);
        try {
            assertThat(publisher.purgePublished()).isPositive();

            assertThat(jdbc.sql("SELECT id FROM outbox_event WHERE id IN (:ids)")
                    .param("ids", List.of(old, recent, unpublished))
                    .query(UUID.class).list())
                    .containsExactlyInAnyOrder(recent, unpublished);
        } finally {
            jdbc.sql("DELETE FROM outbox_event WHERE id IN (:ids)").param("ids", List.of(old, recent, unpublished)).update();
        }
    }

    private UUID insertEvent(Instant occurredAt, Instant publishedAt) {
        UUID id = UUID.randomUUID();
        jdbc.sql("""
                INSERT INTO outbox_event (id, aggregate_type, aggregate_id, event_type, routing_key, payload, occurred_at, published_at)
                VALUES (:id, 'CASE', :aggregateId, 'CASE_CREATED', 'case.created', '{}', :occurredAt, :publishedAt)
                """)
                .param("id", id)
                .param("aggregateId", UUID.randomUUID().toString())
                .param("occurredAt", Timestamp.from(occurredAt))
                .param("publishedAt", publishedAt == null ? null : Timestamp.from(publishedAt), Types.TIMESTAMP)
                .update();
        return id;
    }

    @Test
    void aRolledBackChangeLeavesNoEvent() throws Exception {
        long before = jdbc.sql("SELECT count(*) FROM outbox_event").query(Long.class).single();

        // Unknown request type: the transaction fails, so nothing may be announced.
        mockMvc.perform(post("/api/cases").with(user("citizen.outbox2", "CITIZEN"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"requestTypeCode\": \"NOPE\", \"formData\": {}}"))
                .andExpect(status().isNotFound());

        assertThat(jdbc.sql("SELECT count(*) FROM outbox_event").query(Long.class).single()).isEqualTo(before);
    }

    @Test
    void theTraceOfTheRequestTravelsWithTheEvent() {
        Queue queue = new Queue("test.outbox.trace." + UUID.randomUUID(), false, false, false);
        admin.declareQueue(queue);
        admin.declareBinding(BindingBuilder.bind(queue)
                .to(new TopicExchange(RabbitConfig.EXCHANGE)).with("case.traced"));
        String aggregateId = UUID.randomUUID().toString();

        // A request being traced writes an event...
        Span request = tracer.nextSpan().name("test-request").start();
        try (Tracer.SpanInScope ignored = tracer.withSpan(request)) {
            transactions.executeWithoutResult(status ->
                    writer.append("CASE", aggregateId, "CASE_TRACED", Map.of("caseId", aggregateId)));
        } finally {
            request.end();
        }
        String stored = jdbc.sql("SELECT trace_parent FROM outbox_event WHERE aggregate_id = :id")
                .param("id", aggregateId).query(String.class).single();
        assertThat(stored).startsWith("00-" + request.context().traceId() + "-" + request.context().spanId() + "-");

        // ...and the message published later, from another thread, still carries that trace.
        for (int run = 0; run < 100 && pendingFor(aggregateId) > 0; run++) {
            publisher.publishPending();
        }
        Message message = receiveFor(queue.getName(), aggregateId);
        assertThat(message.getMessageProperties().<String>getHeader("traceparent")).isEqualTo(stored);
        admin.deleteQueue(queue.getName());
    }

    @Test
    void routingKeysFollowTheEventType() {
        assertThat(OutboxWriter.routingKey("CASE_INFO_REQUESTED")).isEqualTo("case.info_requested");
        assertThat(OutboxWriter.routingKey("CASE_SUBMITTED")).isEqualTo("case.submitted");
    }

    private long pendingFor(String caseId) {
        return jdbc.sql("SELECT count(*) FROM outbox_event WHERE aggregate_id = :id AND published_at IS NULL")
                .param("id", caseId).query(Long.class).single();
    }

    /** Other tests' events may be in the queue too: skip them. */
    private Message receiveFor(String queue, String caseId) {
        List<String> skipped = new ArrayList<>();
        for (int i = 0; i < 500; i++) {
            Message message = rabbit.receive(queue, 5_000);
            assertThat(message).as("event for case %s (skipped %s)", caseId, skipped.size()).isNotNull();
            String body = new String(message.getBody(), StandardCharsets.UTF_8);
            if (caseId.equals(JsonPath.read(body, "$.caseId"))) {
                return message;
            }
            skipped.add(body);
        }
        throw new AssertionError("No event for case " + UUID.fromString(caseId));
    }
}
