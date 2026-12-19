package ro.civicdesk.caseservice.appointment;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Clock;
import java.time.LocalDate;
import java.time.ZonedDateTime;

import org.junit.jupiter.api.Test;

import ro.civicdesk.caseservice.config.TimeConfig;

class AppointmentScheduleTest {

    private static AppointmentSchedule at(int year, int month, int day, int hour, int minute) {
        ZonedDateTime now = ZonedDateTime.of(year, month, day, hour, minute, 0, 0, TimeConfig.ROMANIA);
        return new AppointmentSchedule(Clock.fixed(now.toInstant(), TimeConfig.ROMANIA), 2);
    }

    @Test
    void openDaysLeaveOutWeekendsAndPublicHolidays() {
        var days = at(2026, 12, 18, 10, 0).openDays();

        assertThat(days).startsWith(LocalDate.of(2026, 12, 18), LocalDate.of(2026, 12, 21), LocalDate.of(2026, 12, 22),
                LocalDate.of(2026, 12, 23), LocalDate.of(2026, 12, 24), LocalDate.of(2026, 12, 28));
        assertThat(days).doesNotContain(LocalDate.of(2026, 12, 25), LocalDate.of(2027, 1, 1), LocalDate.of(2027, 1, 6),
                LocalDate.of(2027, 1, 7));
        assertThat(days).last().isEqualTo(LocalDate.of(2027, 1, 15)); // the 30-day horizon ends on Sunday 17 January
    }

    @Test
    void todayIsLeftOutOnceItsLastSlotIsWithinTheHour() {
        assertThat(at(2026, 12, 18, 14, 45).openDays()).first().isEqualTo(LocalDate.of(2026, 12, 21));
    }
}
