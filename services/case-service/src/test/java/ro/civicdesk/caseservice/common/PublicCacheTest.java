package ro.civicdesk.caseservice.common;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.concurrent.atomic.AtomicInteger;

import org.junit.jupiter.api.Test;

class PublicCacheTest {

    private static final class MovableClock extends Clock {
        private Instant now = Instant.parse("2026-12-21T10:00:00Z");

        @Override
        public java.time.ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(java.time.ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return now;
        }
    }

    @Test
    void computesOncePerIntervalThenAgain() {
        MovableClock clock = new MovableClock();
        AtomicInteger calls = new AtomicInteger();
        PublicCache<Integer> cache = new PublicCache<>(calls::incrementAndGet, Duration.ofSeconds(30), clock);

        assertThat(cache.get()).isEqualTo(1);
        clock.now = clock.now.plusSeconds(29);
        assertThat(cache.get()).isEqualTo(1);
        clock.now = clock.now.plusSeconds(1);
        assertThat(cache.get()).isEqualTo(2);
    }

    @Test
    void aZeroIntervalComputesEveryTime() {
        AtomicInteger calls = new AtomicInteger();
        PublicCache<Integer> cache = new PublicCache<>(calls::incrementAndGet, Duration.ZERO, Clock.systemUTC());

        cache.get();
        cache.get();

        assertThat(calls).hasValue(2);
    }
}
