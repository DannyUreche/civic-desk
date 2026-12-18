package ro.civicdesk.caseservice.appointment;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;

import org.junit.jupiter.api.Test;

class PublicHolidaysTest {

    @Test
    void orthodoxEasterMatchesTheCalendar() {
        assertThat(PublicHolidays.orthodoxEaster(2024)).isEqualTo(LocalDate.of(2024, 5, 5));
        assertThat(PublicHolidays.orthodoxEaster(2025)).isEqualTo(LocalDate.of(2025, 4, 20));
        assertThat(PublicHolidays.orthodoxEaster(2026)).isEqualTo(LocalDate.of(2026, 4, 12));
        assertThat(PublicHolidays.orthodoxEaster(2027)).isEqualTo(LocalDate.of(2027, 5, 2));
    }

    @Test
    void fixedAndMovingHolidaysCloseTheCounters() {
        assertThat(PublicHolidays.isHoliday(LocalDate.of(2026, 12, 25))).isTrue();
        assertThat(PublicHolidays.isHoliday(LocalDate.of(2026, 12, 1))).isTrue();
        assertThat(PublicHolidays.isHoliday(LocalDate.of(2026, 4, 10))).isTrue(); // Good Friday
        assertThat(PublicHolidays.isHoliday(LocalDate.of(2026, 4, 13))).isTrue(); // Easter Monday
        assertThat(PublicHolidays.isHoliday(LocalDate.of(2026, 6, 1))).isTrue(); // Children's Day and Pentecost Monday
        assertThat(PublicHolidays.isHoliday(LocalDate.of(2026, 12, 22))).isFalse();
    }
}
