package ro.civicdesk.caseservice.transparency;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.LocalDate;
import java.util.List;
import java.util.Locale;
import java.util.stream.Collectors;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import ro.civicdesk.caseservice.config.TimeConfig;

/**
 * Open data (ADR 0031): requests per month, department and service for the last twelve months. Counts and durations
 * only, never a person, a number or a text, so the file can be published under an open licence as it is.
 */
@Service
public class OpenDataService {

    static final int MONTHS = 12;

    private final JdbcClient jdbc;
    private final Clock clock;

    public OpenDataService(JdbcClient jdbc, Clock clock) {
        this.jdbc = jdbc;
        this.clock = clock;
    }

    /** medianDays and onTimePercent are null until something was resolved in that group. */
    public record MonthlyRequests(String month, String department, String requestType, long submitted,
            long approved, long rejected, long open, BigDecimal medianDays, BigDecimal onTimePercent) {
    }

    @Transactional(readOnly = true)
    public List<MonthlyRequests> monthly() {
        LocalDate from = LocalDate.now(clock.withZone(TimeConfig.ROMANIA)).withDayOfMonth(1).minusMonths(MONTHS - 1L);
        return jdbc.sql("""
                        SELECT to_char(submitted_at AT TIME ZONE 'Europe/Bucharest', 'YYYY-MM') AS month,
                               department, request_type_code,
                               count(*) AS submitted,
                               count(*) FILTER (WHERE status IN ('APPROVED', 'ISSUED')) AS approved,
                               count(*) FILTER (WHERE status = 'REJECTED') AS rejected,
                               count(*) FILTER (WHERE closed_at IS NULL) AS open,
                               percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM closed_at - submitted_at))
                                   FILTER (WHERE closed_at IS NOT NULL) / 86400 AS median_days,
                               100.0 * count(*) FILTER (WHERE closed_at IS NOT NULL AND sla_breached_at IS NULL)
                                   / NULLIF(count(*) FILTER (WHERE closed_at IS NOT NULL), 0) AS on_time
                        FROM civic_case
                        WHERE status <> 'DRAFT' AND submitted_at >= :from
                        GROUP BY 1, 2, 3
                        ORDER BY 1, 2, 3
                        """)
                .param("from", Timestamp.from(from.atStartOfDay(TimeConfig.ROMANIA).toInstant()))
                .query((rs, row) -> new MonthlyRequests(rs.getString("month"), rs.getString("department"),
                        rs.getString("request_type_code"), rs.getLong("submitted"), rs.getLong("approved"),
                        rs.getLong("rejected"), rs.getLong("open"), round(rs.getBigDecimal("median_days")),
                        round(rs.getBigDecimal("on_time"))))
                .list();
    }

    /** RFC 4180 CSV with a header; codes and numbers only, so no field needs quoting. */
    public String csv(List<MonthlyRequests> rows) {
        String header = "month,department,request_type,submitted,approved,rejected,open,median_days,on_time_percent\r\n";
        return header + rows.stream()
                .map(r -> String.join(",", r.month(), r.department(), r.requestType(), Long.toString(r.submitted()),
                        Long.toString(r.approved()), Long.toString(r.rejected()), Long.toString(r.open()),
                        plain(r.medianDays()), plain(r.onTimePercent())) + "\r\n")
                .collect(Collectors.joining());
    }

    private static BigDecimal round(BigDecimal value) {
        return value == null ? null : value.setScale(1, RoundingMode.HALF_UP);
    }

    private static String plain(BigDecimal value) {
        return value == null ? "" : value.toPlainString().toLowerCase(Locale.ROOT);
    }
}
