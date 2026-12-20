package ro.civicdesk.caseservice.casefile;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicReference;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

/**
 * Sliding-window counter against guessing access codes on the public status page: per client address
 * and per registration number. In memory, so per instance; a shared store (Redis) is the next step when
 * the service runs on several instances.
 *
 * <p>Bounded, because the keys come from anonymous requests: a key whose attempts have all expired is
 * dropped (when it is next used, and by a sweep at most once per {@link #SWEEP_INTERVAL}), and while
 * {@link #MAX_KEYS} keys are tracked a new key is refused instead of stored. It fails closed: a client or
 * a registration number it cannot track gets no attempt, so filling it never makes guessing free (it does
 * make tracking answer 429 to newcomers until old attempts expire).
 */
@Component
class AttemptLimiter {

    static final int MAX_PER_CLIENT = 20;
    static final int MAX_FAILURES_PER_CASE = 5;
    static final Duration WINDOW = Duration.ofMinutes(15);
    /** A key with its attempts takes a few hundred bytes: some tens of MB at most. */
    static final int MAX_KEYS = 100_000;
    /** A sweep reads every key, so it runs at most this often. */
    static final Duration SWEEP_INTERVAL = Duration.ofMinutes(1);

    private final ConcurrentHashMap<String, Deque<Instant>> attempts = new ConcurrentHashMap<>();
    private final Clock clock;
    private final int maxKeys;
    private final AtomicReference<Instant> lastSweep;

    @Autowired
    AttemptLimiter(Clock clock) {
        this(clock, MAX_KEYS);
    }

    AttemptLimiter(Clock clock, int maxKeys) {
        this.clock = clock;
        this.maxKeys = maxKeys;
        this.lastSweep = new AtomicReference<>(clock.instant());
    }

    /** Records an attempt and returns false when the key is over its limit or cannot be tracked. */
    boolean tryAcquire(String key, int limit) {
        Instant now = clock.instant();
        if (!hasRoomFor(key, now)) {
            return false;
        }
        boolean[] acquired = {false};
        attempts.compute(key, (k, window) -> {
            Deque<Instant> current = window != null ? window : new ArrayDeque<>();
            prune(current, now);
            if (current.size() < limit) {
                current.addLast(now);
                acquired[0] = true;
            }
            return current.isEmpty() ? null : current;
        });
        return acquired[0];
    }

    /**
     * True while the key has reached the limit, without recording an attempt. A key the limiter does not
     * hold counts as blocked while it is full: its failures could not be counted.
     */
    boolean isBlocked(String key, int limit) {
        Instant now = clock.instant();
        if (!hasRoomFor(key, now)) {
            return true;
        }
        boolean[] blocked = {false};
        attempts.computeIfPresent(key, (k, window) -> {
            prune(window, now);
            blocked[0] = window.size() >= limit;
            return window.isEmpty() ? null : window;
        });
        return blocked[0];
    }

    /**
     * Records a failure, always: a failure that passed {@link #isBlocked} is counted even if the limiter
     * filled up meanwhile, so it holds at most {@link #MAX_KEYS} plus the requests in flight.
     */
    void record(String key) {
        Instant now = clock.instant();
        attempts.compute(key, (k, window) -> {
            Deque<Instant> current = window != null ? window : new ArrayDeque<>();
            prune(current, now);
            current.addLast(now);
            return current;
        });
    }

    /** Number of keys held; for tests. */
    int size() {
        return attempts.size();
    }

    boolean tracks(String key) {
        return attempts.containsKey(key);
    }

    private boolean hasRoomFor(String key, Instant now) {
        sweepIfDue(now);
        return attempts.size() < maxKeys || attempts.containsKey(key);
    }

    private void sweepIfDue(Instant now) {
        Instant last = lastSweep.get();
        if (now.isBefore(last.plus(SWEEP_INTERVAL)) || !lastSweep.compareAndSet(last, now)) {
            return;
        }
        for (String key : attempts.keySet()) {
            attempts.computeIfPresent(key, (k, window) -> {
                prune(window, now);
                return window.isEmpty() ? null : window;
            });
        }
    }

    private static void prune(Deque<Instant> window, Instant now) {
        Instant start = now.minus(WINDOW);
        while (!window.isEmpty() && window.peekFirst().isBefore(start)) {
            window.pollFirst();
        }
    }
}
