package ro.civicdesk.caseservice.outbox;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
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

import com.jayway.jsonpath.JsonPath;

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
