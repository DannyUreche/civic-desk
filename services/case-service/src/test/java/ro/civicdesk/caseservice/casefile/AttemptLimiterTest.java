package ro.civicdesk.caseservice.casefile;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;

import org.junit.jupiter.api.Test;

/** The tracking limiter must stay small whatever anonymous clients send. */
class AttemptLimiterTest {

    /** A clock the test moves forward. */
    private static final class TestClock extends Clock {
        private Instant now = Instant.parse("2026-03-02T10:00:00Z");

        void advance(Duration duration) {
            now = now.plus(duration);
        }

        @Override
        public Instant instant() {
            return now;
        }

        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return this;
        }
    }

    private final TestClock clock = new TestClock();

    @Test
    void keysWhoseAttemptsExpiredAreDropped() {
        AttemptLimiter limiter = new AttemptLimiter(clock, 1_000);
        for (int i = 0; i < 50; i++) {
            limiter.record("case:CD-2026-%06d".formatted(i));
        }
        assertThat(limiter.size()).isEqualTo(50);

        clock.advance(AttemptLimiter.WINDOW.plus(AttemptLimiter.SWEEP_INTERVAL));
        limiter.tryAcquire("client:10.0.0.1", AttemptLimiter.MAX_PER_CLIENT);

        assertThat(limiter.size()).isEqualTo(1);
        assertThat(limiter.tracks("client:10.0.0.1")).isTrue();
    }

    @Test
    void aKeyIsDroppedWhenItIsCheckedAfterItsWindow() {
        AttemptLimiter limiter = new AttemptLimiter(clock, 1_000);
        limiter.record("case:CD-2026-000001");

        clock.advance(AttemptLimiter.WINDOW.plusSeconds(1));

        assertThat(limiter.isBlocked("case:CD-2026-000001", 1)).isFalse();
        assertThat(limiter.tracks("case:CD-2026-000001")).isFalse();
    }

    @Test
    void aFullLimiterRefusesNewKeysButKeepsCountingKnownOnes() {
        AttemptLimiter limiter = new AttemptLimiter(clock, 3);
        assertThat(limiter.tryAcquire("client:a", 2)).isTrue();
        assertThat(limiter.tryAcquire("client:b", 2)).isTrue();
        limiter.record("case:c");

        assertThat(limiter.tryAcquire("client:d", 2)).isFalse();
        assertThat(limiter.isBlocked("case:e", 5)).isTrue();
        assertThat(limiter.size()).isEqualTo(3);

        assertThat(limiter.tryAcquire("client:a", 2)).isTrue();
        assertThat(limiter.tryAcquire("client:a", 2)).isFalse();
        assertThat(limiter.isBlocked("case:c", 5)).isFalse();
    }

    @Test
    void aFullLimiterGivesNoAttemptOnANumberItCannotCount() {
        AttemptLimiter limiter = new AttemptLimiter(clock, 2);
        limiter.tryAcquire("client:a", 5);
        limiter.tryAcquire("client:b", 5);

        // Guessing on a number whose failures would not be stored would be unlimited.
        assertThat(limiter.isBlocked("case:CD-2026-000001", AttemptLimiter.MAX_FAILURES_PER_CASE)).isTrue();

        clock.advance(AttemptLimiter.WINDOW.plus(AttemptLimiter.SWEEP_INTERVAL));
        assertThat(limiter.isBlocked("case:CD-2026-000001", AttemptLimiter.MAX_FAILURES_PER_CASE)).isFalse();
    }

    @Test
    void aFailureIsCountedEvenIfTheLimiterFilledUpAfterTheCheck() {
        AttemptLimiter limiter = new AttemptLimiter(clock, 2);
        assertThat(limiter.isBlocked("case:CD-2026-000001", 1)).isFalse();
        limiter.tryAcquire("client:a", 5);
        limiter.tryAcquire("client:b", 5);

        limiter.record("case:CD-2026-000001");

        assertThat(limiter.isBlocked("case:CD-2026-000001", 1)).isTrue();
    }

    @Test
    void aFullLimiterTakesNewKeysAgainOnceOldAttemptsExpire() {
        AttemptLimiter limiter = new AttemptLimiter(clock, 2);
        limiter.tryAcquire("client:a", 5);
        limiter.tryAcquire("client:b", 5);
        assertThat(limiter.tryAcquire("client:c", 5)).isFalse();

        clock.advance(AttemptLimiter.WINDOW.plus(AttemptLimiter.SWEEP_INTERVAL));

        assertThat(limiter.tryAcquire("client:c", 5)).isTrue();
        assertThat(limiter.size()).isEqualTo(1);
    }

    @Test
    void ipv6ClientsAreCountedPerSlash64() {
        assertThat(PublicTrackingService.clientKey("2001:db8:1:2::1"))
                .isEqualTo(PublicTrackingService.clientKey("2001:0db8:0001:0002:ffff:ffff:ffff:ffff"))
                .isEqualTo("client:20010db800010002::/64");
        assertThat(PublicTrackingService.clientKey("2001:db8:1:3::1"))
                .isNotEqualTo(PublicTrackingService.clientKey("2001:db8:1:2::1"));
        assertThat(PublicTrackingService.clientKey("::ffff:192.0.2.7")).isEqualTo("client:192.0.2.7");
        assertThat(PublicTrackingService.clientKey("192.0.2.7")).isEqualTo("client:192.0.2.7");
    }

    @Test
    void whatIsNotAnAddressSharesOneKey() {
        assertThat(PublicTrackingService.clientKey("x".repeat(10_000))).isEqualTo("client:other");
        assertThat(PublicTrackingService.clientKey("example.org")).isEqualTo("client:other");
        assertThat(PublicTrackingService.clientKey("abc:xyz")).isEqualTo("client:other");
        assertThat(PublicTrackingService.clientKey(null)).isEqualTo("client:other");
    }
}
