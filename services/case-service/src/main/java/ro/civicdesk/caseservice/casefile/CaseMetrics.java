package ro.civicdesk.caseservice.casefile;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.EnumMap;
import java.util.Map;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

import io.micrometer.core.instrument.Gauge;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.binder.MeterBinder;

/**
 * Business gauges for Prometheus (ADR 0025): cases per status, cases past their SLA, and the outbox backlog. They
 * are read from the database when Prometheus scrapes, at most once per {@link #MAX_AGE}, so every replica reports
 * the same numbers and nothing has to be kept in step with the code that changes a case.
 */
@Component
class CaseMetrics implements MeterBinder {

    private static final Logger log = LoggerFactory.getLogger(CaseMetrics.class);

    /** Prometheus scrapes every 15 s; one snapshot serves all the gauges of a scrape. */
    static final Duration MAX_AGE = Duration.ofSeconds(10);

    private final JdbcClient jdbc;
    private final Clock clock;
    private volatile Snapshot snapshot;

    CaseMetrics(JdbcClient jdbc, Clock clock) {
        this.jdbc = jdbc;
        this.clock = clock;
    }

    @Override
    public void bindTo(MeterRegistry registry) {
        for (CaseStatus status : CaseStatus.values()) {
            Gauge.builder("civicdesk.cases", this, m -> m.current().count(status))
                    .description("Cases in each status")
                    .tag("status", status.name())
                    .register(registry);
        }
        Gauge.builder("civicdesk.cases.overdue", this, m -> m.current().overdue())
                .description("Open cases past their SLA deadline")
                .register(registry);
        Gauge.builder("civicdesk.outbox.pending", this, m -> m.current().outboxPending())
                .description("Case events not yet published to RabbitMQ")
                .register(registry);
        Gauge.builder("civicdesk.outbox.oldest.age", this, m -> m.current().oldestPendingSeconds())
                .description("Age of the oldest unpublished case event")
                .baseUnit("seconds")
                .register(registry);
    }

    private Snapshot current() {
        Snapshot last = snapshot;
        Instant now = clock.instant();
        if (last != null && last.takenAt().plus(MAX_AGE).isAfter(now)) {
            return last;
        }
        try {
            last = read(now);
        } catch (RuntimeException e) {
            // A scrape must not fail because the database is down: the gauges go blank and "up" stays 1.
            log.warn("Could not read case metrics: {}", e.getMessage());
            last = Snapshot.unknown(now);
        }
        snapshot = last;
        return last;
    }

    private Snapshot read(Instant now) {
        Map<CaseStatus, Long> byStatus = new EnumMap<>(CaseStatus.class);
        jdbc.sql("SELECT status, count(*) AS n FROM civic_case GROUP BY status")
                .query((rs, row) -> Map.entry(CaseStatus.valueOf(rs.getString("status")), rs.getLong("n")))
                .list()
                .forEach(e -> byStatus.put(e.getKey(), e.getValue()));
        long overdue = jdbc.sql("SELECT count(*) FROM civic_case WHERE sla_breached_at IS NOT NULL AND closed_at IS NULL")
                .query(Long.class).single();
        Map<String, Object> outbox = jdbc.sql("""
                        SELECT count(*) AS pending,
                               coalesce(extract(epoch FROM now() - min(occurred_at)), 0) AS oldest_seconds
                        FROM outbox_event WHERE published_at IS NULL""")
                .query().singleRow();
        return new Snapshot(now, byStatus, overdue, ((Number) outbox.get("pending")).doubleValue(),
                ((Number) outbox.get("oldest_seconds")).doubleValue());
    }

    private record Snapshot(Instant takenAt, Map<CaseStatus, Long> byStatus, double overdue, double outboxPending,
                            double oldestPendingSeconds) {

        static Snapshot unknown(Instant now) {
            return new Snapshot(now, null, Double.NaN, Double.NaN, Double.NaN);
        }

        double count(CaseStatus status) {
            return byStatus == null ? Double.NaN : byStatus.getOrDefault(status, 0L);
        }
    }
}
