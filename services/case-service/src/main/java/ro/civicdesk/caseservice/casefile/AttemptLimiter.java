package ro.civicdesk.caseservice.casefile;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

import org.springframework.stereotype.Component;

/**
 * Sliding-window counter against guessing access codes on the public status page: per client address
 * and per registration number. In memory, so per instance; a shared store (Redis) is the next step when
 * the service runs on several instances.
 */
@Component
class AttemptLimiter {

    static final int MAX_PER_CLIENT = 20;
    static final int MAX_FAILURES_PER_CASE = 5;
    static final Duration WINDOW = Duration.ofMinutes(15);

    private final Map<String, Deque<Instant>> attempts = new ConcurrentHashMap<>();
    private final Clock clock;

    AttemptLimiter(Clock clock) {
        this.clock = clock;
    }

    /** Records an attempt and returns false when the key is over its limit. */
    boolean tryAcquire(String key, int limit) {
        Instant now = clock.instant();
        Deque<Instant> window = attempts.computeIfAbsent(key, k -> new ArrayDeque<>());
        synchronized (window) {
            prune(window, now);
            if (window.size() >= limit) {
                return false;
            }
            window.addLast(now);
            return true;
        }
    }

    /** True while the key has reached the limit (without recording an attempt). */
    boolean isBlocked(String key, int limit) {
        Deque<Instant> window = attempts.get(key);
        if (window == null) {
            return false;
        }
        synchronized (window) {
            prune(window, clock.instant());
            return window.size() >= limit;
        }
    }

    void record(String key) {
        Deque<Instant> window = attempts.computeIfAbsent(key, k -> new ArrayDeque<>());
        synchronized (window) {
            window.addLast(clock.instant());
        }
    }

    private static void prune(Deque<Instant> window, Instant now) {
        while (!window.isEmpty() && window.peekFirst().isBefore(now.minus(WINDOW))) {
            window.pollFirst();
        }
    }
}
