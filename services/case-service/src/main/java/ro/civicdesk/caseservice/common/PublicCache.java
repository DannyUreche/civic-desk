package ro.civicdesk.caseservice.common;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.function.Supplier;

/**
 * Keeps an anonymous, aggregate answer for a short time: the home page, the issue map and the open data are read by
 * every visitor, and each read would otherwise scan the cases. One caller computes a stale value while the others
 * wait for it, so a burst of visitors runs the query once. A time-to-live of zero turns caching off (tests).
 */
public final class PublicCache<T> {

    private final Supplier<T> source;
    private final Duration ttl;
    private final Clock clock;
    private T value;
    private Instant expiresAt = Instant.MIN;

    public PublicCache(Supplier<T> source, Duration ttl, Clock clock) {
        this.source = source;
        this.ttl = ttl;
        this.clock = clock;
    }

    public synchronized T get() {
        if (ttl.isZero()) {
            return source.get();
        }
        Instant now = clock.instant();
        if (value == null || !now.isBefore(expiresAt)) {
            value = source.get();
            expiresAt = now.plus(ttl);
        }
        return value;
    }
}
