package ro.civicdesk.caseservice.document;

import java.net.http.HttpClient;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.MediaType;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

import io.micrometer.observation.ObservationRegistry;

/** REST implementation of {@link DocumentClient} against document-service. */
@Component
public class HttpDocumentClient implements DocumentClient {

    private static final ParameterizedTypeReference<List<DocumentInfo>> DOCUMENT_LIST = new ParameterizedTypeReference<>() { };

    private final RestClient restClient;

    public HttpDocumentClient(@Value("${civicdesk.document-service.url}") String baseUrl,
            ObservationRegistry observations) {
        HttpClient httpClient = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).build();
        JdkClientHttpRequestFactory requestFactory = new JdkClientHttpRequestFactory(httpClient);
        requestFactory.setReadTimeout(Duration.ofSeconds(10));
        // The observation registry adds a client span and the traceparent header (ADR 0015).
        this.restClient = RestClient.builder()
                .baseUrl(baseUrl)
                .requestFactory(requestFactory)
                .observationRegistry(observations)
                .build();
    }

    @Override
    public List<DocumentInfo> listForCase(UUID caseId, String accessToken) {
        try {
            List<DocumentInfo> documents = restClient.get()
                    .uri("/api/documents?caseId={caseId}", caseId)
                    .headers(h -> h.setBearerAuth(accessToken))
                    .retrieve()
                    .body(DOCUMENT_LIST);
            return documents == null ? List.of() : documents;
        } catch (RestClientException ex) {
            throw new DocumentServiceUnavailableException(ex);
        }
    }

    @Override
    public void lockCase(UUID caseId, String accessToken) {
        try {
            restClient.post()
                    .uri("/api/documents/lock")
                    .headers(h -> h.setBearerAuth(accessToken))
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(Map.of("caseId", caseId))
                    .retrieve()
                    .toBodilessEntity();
        } catch (RestClientException ex) {
            throw new DocumentServiceUnavailableException(ex);
        }
    }

    public static class DocumentServiceUnavailableException extends RuntimeException {
        public DocumentServiceUnavailableException(Throwable cause) {
            super("document-service is not available", cause);
        }
    }
}
