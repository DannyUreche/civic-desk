package ro.civicdesk.caseservice.config;

import org.springframework.boot.micrometer.observation.autoconfigure.ObservationRegistryCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.server.observation.ServerRequestObservationContext;

import io.micrometer.observation.ObservationPredicate;
import io.micrometer.observation.ObservationRegistry;

/**
 * Keeps traces about user work (ADR 0015): health probes and the outbox/SLA polling jobs run every
 * few seconds and would bury real requests, so they are not observed.
 */
@Configuration
public class TracingConfig {

    @Bean
    ObservationRegistryCustomizer<ObservationRegistry> skipBackgroundNoise() {
        ObservationPredicate predicate = (name, context) -> {
            if (name.startsWith("tasks.scheduled")) {
                return false;
            }
            if (context instanceof ServerRequestObservationContext server) {
                String uri = server.getCarrier().getRequestURI();
                return !uri.startsWith("/health") && !uri.equals("/metrics");
            }
            return true;
        };
        return registry -> registry.observationConfig().observationPredicate(predicate);
    }
}
