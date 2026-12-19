package ro.civicdesk.caseservice.appointment;

import java.time.Clock;
import java.time.DayOfWeek;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZonedDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import ro.civicdesk.caseservice.config.TimeConfig;

/**
 * When the counters are open (ADR 0029): working days that are not public holidays, half-hour slots from 09:00 to
 * 16:00 Romanian time, bookable from one hour ahead up to {@value #HORIZON_DAYS} days. The number of desks per
 * department is configuration.
 */
@Component
public class AppointmentSchedule {

    public static final Set<String> DEPARTMENTS = Set.of("TAX", "URBANISM", "PUBLIC_WORKS");
    static final Duration SLOT = Duration.ofMinutes(30);
    static final LocalTime OPENS = LocalTime.of(9, 0);
    static final LocalTime CLOSES = LocalTime.of(16, 0);
    static final Duration LEAD = Duration.ofHours(1);
    static final int HORIZON_DAYS = 30;

    private final Clock clock;
    private final int desks;

    public AppointmentSchedule(Clock clock, @Value("${civicdesk.appointments.desks:2}") int desks) {
        this.clock = clock;
        this.desks = desks;
    }

    public int desks() {
        return desks;
    }

    /** The days, from today in Romania, that still have a bookable slot: weekends and public holidays left out. */
    public List<LocalDate> openDays() {
        List<LocalDate> days = new ArrayList<>();
        LocalDate today = LocalDate.now(clock.withZone(TimeConfig.ROMANIA));
        for (LocalDate day = today; !day.isAfter(today.plusDays(HORIZON_DAYS)); day = day.plusDays(1)) {
            if (!slots(day).isEmpty()) {
                days.add(day);
            }
        }
        return days;
    }

    /** The slot starts of a day that can still be booked; empty on weekends and outside the horizon. */
    public List<Instant> slots(LocalDate day) {
        List<Instant> slots = new ArrayList<>();
        if (!isWorkingDay(day)) {
            return slots;
        }
        for (LocalTime t = OPENS; t.isBefore(CLOSES); t = t.plus(SLOT)) {
            Instant start = ZonedDateTime.of(day, t, TimeConfig.ROMANIA).toInstant();
            if (bookable(start)) {
                slots.add(start);
            }
        }
        return slots;
    }

    /** True for the start of an open slot between one hour and {@value #HORIZON_DAYS} days from now. */
    public boolean isBookable(Instant start) {
        ZonedDateTime local = start.atZone(TimeConfig.ROMANIA);
        LocalTime time = local.toLocalTime();
        boolean onGrid = time.getSecond() == 0 && time.getNano() == 0 && time.getMinute() % SLOT.toMinutes() == 0
                && !time.isBefore(OPENS) && time.isBefore(CLOSES);
        return onGrid && isWorkingDay(local.toLocalDate()) && bookable(start);
    }

    private boolean bookable(Instant start) {
        Instant now = clock.instant();
        return !start.isBefore(now.plus(LEAD)) && start.isBefore(now.plus(Duration.ofDays(HORIZON_DAYS)));
    }

    private static boolean isWorkingDay(LocalDate day) {
        return day.getDayOfWeek() != DayOfWeek.SATURDAY && day.getDayOfWeek() != DayOfWeek.SUNDAY
                && !PublicHolidays.isHoliday(day);
    }
}
