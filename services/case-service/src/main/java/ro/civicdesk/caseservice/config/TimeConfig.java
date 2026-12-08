package ro.civicdesk.caseservice.config;

import java.time.Clock;
import java.time.ZoneId;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * A single Clock bean so business code never calls Instant.now() directly: tests can replace it
 * with a fixed clock. Zone is Romania: years in registration numbers follow local time.
 */
@Configuration
public class TimeConfig {

    public static final ZoneId ROMANIA = ZoneId.of("Europe/Bucharest");

    @Bean
    Clock clock() {
        return Clock.system(ROMANIA);
    }
}
