package ro.civicdesk.caseservice.document;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;

import io.micrometer.observation.ObservationRegistry;
import ro.civicdesk.caseservice.contract.Contract;
import ro.civicdesk.caseservice.contract.Contract.Interaction;
import ro.civicdesk.caseservice.document.DocumentClient.DocumentInfo;

/**
 * The real {@link HttpDocumentClient} against a stub document-service that answers with the contract's
 * examples (contracts/, ADR 0022): checks the request the client sends and that it reads the response.
 */
class DocumentClientContractTests {

    private static final Contract CONTRACT = Contract.load("case-service--document-service.json");

    private final UUID caseId = UUID.randomUUID();
    private final Map<String, String> values = Map.of("caseId", caseId.toString());

    private HttpServer server;
    private String method;
    private String path;
    private String authorization;
    private String body;

    @AfterEach
    void stop() {
        if (server != null) {
            server.stop(0);
        }
    }

    @Test
    void listsTheDocumentsOfACase() throws IOException {
        Interaction interaction = CONTRACT.interaction("documents-of-case");

        List<DocumentInfo> documents = client(interaction).listForCase(caseId, "citizen-token");

        assertSentAsDescribed(interaction);
        assertThat(documents).singleElement().satisfies(d -> {
            assertThat(d.documentType()).isEqualTo("ID_CARD");
            assertThat(d.sizeBytes()).isEqualTo(10);
            assertThat(d.locked()).isFalse();
            assertThat(d.uploadedAt()).isNotNull();
        });
    }

    @Test
    void locksTheDocumentsOfACase() throws IOException {
        Interaction interaction = CONTRACT.interaction("lock-documents");

        client(interaction).lockCase(caseId, "citizen-token");

        assertSentAsDescribed(interaction);
        assertThat(Contract.JSON.readTree(body)).isEqualTo(Contract.fill(interaction.request().body(), values));
    }

    @Test
    void everyInteractionHasAConsumerTest() {
        assertThat(CONTRACT.interactions()).extracting(Interaction::id)
                .containsExactlyInAnyOrder("documents-of-case", "lock-documents");
    }

    private HttpDocumentClient client(Interaction interaction) throws IOException {
        server = HttpServer.create(new InetSocketAddress("localhost", 0), 0);
        server.createContext("/", exchange -> answer(exchange, interaction));
        server.start();
        return new HttpDocumentClient("http://localhost:" + server.getAddress().getPort(), ObservationRegistry.NOOP);
    }

    private void answer(HttpExchange exchange, Interaction interaction) throws IOException {
        method = exchange.getRequestMethod();
        path = exchange.getRequestURI().toString();
        authorization = exchange.getRequestHeaders().getFirst("Authorization");
        body = new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
        if (interaction.response().body() == null) {
            exchange.sendResponseHeaders(interaction.response().status(), -1);
        } else {
            byte[] json = Contract.fill(interaction.response().body(), values).toString().getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(interaction.response().status(), json.length);
            exchange.getResponseBody().write(json);
        }
        exchange.close();
    }

    private void assertSentAsDescribed(Interaction interaction) {
        assertThat(method).isEqualTo(interaction.request().method());
        assertThat(path).isEqualTo(Contract.fill(interaction.request().path(), values));
        assertThat(authorization).isEqualTo("Bearer citizen-token");
    }
}
