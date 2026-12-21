package ro.civicdesk.caseservice.appointment;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;

import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import ro.civicdesk.caseservice.audit.Actor;
import ro.civicdesk.caseservice.audit.AuditLog;
import ro.civicdesk.caseservice.casefile.AccessCodeGenerator;
import ro.civicdesk.caseservice.common.ApiExceptions.ConflictException;
import ro.civicdesk.caseservice.common.ApiExceptions.NotFoundException;
import ro.civicdesk.caseservice.common.ApiExceptions.ValidationException;
import ro.civicdesk.caseservice.common.CurrentUser;
import ro.civicdesk.caseservice.common.FieldError;
import ro.civicdesk.caseservice.config.TimeConfig;

/**
 * Counter appointments (ADR 0029). Double booking is ruled out by the database: a booking inserts the lowest free
 * desk of the slot in one statement, and the partial unique index on (department, start, desk) rejects a desk that a
 * concurrent booking took first; the booking then tries the next desk, and answers {@code SLOT_FULL} when none is left.
 */
@Service
public class AppointmentService {

    static final int MAX_UPCOMING = 3;
    static final int MAX_TOPIC = 300;

    private final JdbcClient jdbc;
    private final TransactionTemplate transactions;
    private final AuditLog auditLog;
    private final AppointmentSchedule schedule;
    private final AccessCodeGenerator codes;
    private final Clock clock;

    public AppointmentService(JdbcClient jdbc, TransactionTemplate transactions, AuditLog auditLog,
            AppointmentSchedule schedule, AccessCodeGenerator codes, Clock clock) {
        this.jdbc = jdbc;
        this.transactions = transactions;
        this.auditLog = auditLog;
        this.schedule = schedule;
        this.codes = codes;
        this.clock = clock;
    }

    public record Slot(Instant startsAt, int free) {
    }

    public record BookingRequest(String department, Instant startsAt, UUID caseId, String topic) {
    }

    /** What the citizen sees of their own appointment. */
    public record Appointment(UUID id, String reference, String department, Instant startsAt, int desk,
            UUID caseId, String registrationNumber, String topic, String status) {
    }

    /** One line of a department's day at the counter. */
    public record CounterAppointment(UUID id, String reference, String department, Instant startsAt, int desk,
            String citizenName, UUID caseId, String registrationNumber, String topic) {
    }

    /** Free desks per bookable slot of a day; nothing about who booked. */
    @Transactional(readOnly = true)
    public List<LocalDate> openDays() {
        return schedule.openDays();
    }

    public List<Slot> slots(String department, LocalDate day) {
        requireDepartment(department);
        List<Instant> starts = schedule.slots(day);
        if (starts.isEmpty()) {
            return List.of();
        }
        Map<Instant, Integer> taken = jdbc.sql("""
                        SELECT starts_at, count(*) AS taken FROM appointment
                        WHERE department = :department AND status = 'BOOKED' AND starts_at >= :from AND starts_at <= :to
                        GROUP BY starts_at
                        """)
                .param("department", department)
                .param("from", Timestamp.from(starts.getFirst()))
                .param("to", Timestamp.from(starts.getLast()))
                .query((rs, row) -> Map.entry(rs.getTimestamp("starts_at").toInstant(), rs.getInt("taken")))
                .list().stream().collect(Collectors.toMap(Map.Entry::getKey, Map.Entry::getValue));
        return starts.stream()
                .map(s -> new Slot(s, Math.max(0, schedule.desks() - taken.getOrDefault(s, 0))))
                .toList();
    }

    public Appointment book(CurrentUser citizen, BookingRequest request) {
        validate(citizen, request);
        String topic = request.topic() == null || request.topic().isBlank() ? null : request.topic().strip();
        for (int attempt = 0; attempt < schedule.desks(); attempt++) {
            try {
                UUID id = transactions.execute(tx -> insert(citizen, request, topic));
                if (id == null) {
                    throw new ConflictException("SLOT_FULL", "Every desk is booked at this time");
                }
                return mine(citizen, id);
            } catch (DuplicateKeyException e) {
                if (String.valueOf(e.getMessage()).contains("appointment_citizen_slot_uq")) {
                    throw new ConflictException("ALREADY_BOOKED", "You already have an appointment at this time");
                }
                // A concurrent booking took the same desk first: look for the next free one.
            }
        }
        throw new ConflictException("SLOT_FULL", "Every desk is booked at this time");
    }

    private UUID insert(CurrentUser citizen, BookingRequest request, String topic) {
        // One booking per citizen at a time, until this transaction ends: parallel requests would all count
        // fewer than the limit before any of them inserted.
        jdbc.sql("SELECT pg_advisory_xact_lock(hashtext('appointment:' || :me))")
                .param("me", citizen.id())
                .query((rs, n) -> 0).list();
        int upcoming = jdbc.sql("""
                        SELECT count(*) FROM appointment
                        WHERE citizen_id = :me AND status = 'BOOKED' AND starts_at > :now
                        """)
                .param("me", citizen.id()).param("now", Timestamp.from(clock.instant()))
                .query(Integer.class).single();
        if (upcoming >= MAX_UPCOMING) {
            throw new ConflictException("TOO_MANY_APPOINTMENTS", "At most " + MAX_UPCOMING + " upcoming appointments");
        }
        UUID id = UUID.randomUUID();
        String reference = "P-" + codes.generate().substring(0, 6);
        int inserted = jdbc.sql("""
                        INSERT INTO appointment (id, reference, department, starts_at, desk, citizen_id, citizen_name,
                                                 case_id, topic, status, created_at)
                        SELECT :id, :reference, :department, :start, d.desk, :me, :name, :caseId, :topic, 'BOOKED', :now
                        FROM generate_series(1, :desks) AS d(desk)
                        WHERE NOT EXISTS (SELECT 1 FROM appointment a
                                          WHERE a.department = :department AND a.starts_at = :start
                                            AND a.desk = d.desk AND a.status = 'BOOKED')
                        ORDER BY d.desk
                        LIMIT 1
                        """)
                .param("id", id).param("reference", reference).param("department", request.department())
                .param("start", Timestamp.from(request.startsAt())).param("me", citizen.id())
                .param("name", citizen.fullName()).param("caseId", request.caseId()).param("topic", topic)
                .param("now", Timestamp.from(clock.instant())).param("desks", schedule.desks())
                .update();
        if (inserted == 0) {
            return null;
        }
        auditLog.append(Actor.of(citizen), "APPOINTMENT_BOOKED", "APPOINTMENT", id.toString(),
                Map.of("department", request.department(), "startsAt", request.startsAt().toString()));
        return id;
    }

    /** The citizen's appointments, upcoming first in time order, then the past and cancelled ones. */
    @Transactional(readOnly = true)
    public List<Appointment> mine(CurrentUser citizen) {
        return jdbc.sql(SELECT_MINE + " WHERE a.citizen_id = :me ORDER BY a.starts_at DESC")
                .param("me", citizen.id())
                .query(AppointmentService::appointment)
                .list();
    }

    @Transactional
    public Appointment cancel(CurrentUser citizen, UUID id) {
        Appointment appointment = mine(citizen, id);
        if (!"BOOKED".equals(appointment.status())) {
            return appointment;
        }
        if (!appointment.startsAt().isAfter(clock.instant())) {
            throw new ConflictException("APPOINTMENT_PAST", "The appointment has already started");
        }
        jdbc.sql("UPDATE appointment SET status = 'CANCELLED', cancelled_at = :now WHERE id = :id")
                .param("now", Timestamp.from(clock.instant())).param("id", id).update();
        auditLog.append(Actor.of(citizen), "APPOINTMENT_CANCELLED", "APPOINTMENT", id.toString(), Map.of());
        return mine(citizen, id);
    }

    /** A day at the counters of the clerk's departments, in time and desk order. */
    @Transactional(readOnly = true)
    public List<CounterAppointment> day(CurrentUser clerk, LocalDate day) {
        if (clerk.departments().isEmpty()) {
            return List.of();
        }
        Instant from = day.atStartOfDay(TimeConfig.ROMANIA).toInstant();
        Instant to = day.plusDays(1).atStartOfDay(TimeConfig.ROMANIA).toInstant();
        return jdbc.sql("""
                        SELECT a.id, a.reference, a.department, a.starts_at, a.desk, a.citizen_name, a.case_id,
                               c.registration_number, a.topic
                        FROM appointment a LEFT JOIN civic_case c ON c.id = a.case_id
                        WHERE a.status = 'BOOKED' AND a.department IN (:departments)
                          AND a.starts_at >= :from AND a.starts_at < :to
                        ORDER BY a.starts_at, a.department, a.desk
                        """)
                .param("departments", clerk.departments())
                .param("from", Timestamp.from(from)).param("to", Timestamp.from(to))
                .query((rs, row) -> new CounterAppointment(rs.getObject("id", UUID.class), rs.getString("reference"),
                        rs.getString("department"), rs.getTimestamp("starts_at").toInstant(), rs.getInt("desk"),
                        rs.getString("citizen_name"), rs.getObject("case_id", UUID.class),
                        rs.getString("registration_number"), rs.getString("topic")))
                .list();
    }

    /** Data rights (ADR 0023): appointments are not public records, so erasure deletes them all. */
    public void eraseAll(CurrentUser citizen) {
        jdbc.sql("DELETE FROM appointment WHERE citizen_id = :me").param("me", citizen.id()).update();
    }

    private static final String SELECT_MINE = """
            SELECT a.id, a.reference, a.department, a.starts_at, a.desk, a.case_id, c.registration_number, a.topic,
                   a.status
            FROM appointment a LEFT JOIN civic_case c ON c.id = a.case_id
            """;

    private Appointment mine(CurrentUser citizen, UUID id) {
        return jdbc.sql(SELECT_MINE + " WHERE a.id = :id AND a.citizen_id = :me")
                .param("id", id).param("me", citizen.id())
                .query(AppointmentService::appointment)
                .optional()
                .orElseThrow(() -> new NotFoundException("Appointment not found"));
    }

    private static Appointment appointment(ResultSet rs, int row) throws SQLException {
        return new Appointment(rs.getObject("id", UUID.class), rs.getString("reference"), rs.getString("department"),
                rs.getTimestamp("starts_at").toInstant(), rs.getInt("desk"), rs.getObject("case_id", UUID.class),
                rs.getString("registration_number"), rs.getString("topic"), rs.getString("status"));
    }

    private void validate(CurrentUser citizen, BookingRequest request) {
        List<FieldError> errors = new ArrayList<>();
        if (request.department() == null || !AppointmentSchedule.DEPARTMENTS.contains(request.department())) {
            errors.add(new FieldError("department", "REQUIRED"));
        }
        if (request.startsAt() == null || !schedule.isBookable(request.startsAt())) {
            errors.add(new FieldError("startsAt", "SLOT_UNAVAILABLE"));
        }
        if (request.topic() != null && request.topic().length() > MAX_TOPIC) {
            errors.add(new FieldError("topic", "TOO_LONG"));
        }
        if (request.caseId() != null && jdbc.sql("""
                        SELECT count(*) FROM civic_case WHERE id = :id AND applicant_id = :me AND status <> 'DRAFT'
                        """)
                .param("id", request.caseId()).param("me", citizen.id()).query(Integer.class).single() == 0) {
            errors.add(new FieldError("caseId", "UNKNOWN_CASE"));
        }
        if (!errors.isEmpty()) {
            throw new ValidationException(errors);
        }
    }

    private static void requireDepartment(String department) {
        if (department == null || !AppointmentSchedule.DEPARTMENTS.contains(department)) {
            throw new ValidationException(List.of(new FieldError("department", "REQUIRED")));
        }
    }
}
