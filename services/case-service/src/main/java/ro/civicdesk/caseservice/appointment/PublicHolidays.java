package ro.civicdesk.caseservice.appointment;

import java.time.LocalDate;
import java.time.MonthDay;
import java.util.Set;

/** Romanian public holidays (Labour Code, art. 139): the counters are closed on them (ADR 0029). */
public final class PublicHolidays {

    private static final Set<MonthDay> FIXED = Set.of(
            MonthDay.of(1, 1), MonthDay.of(1, 2), // New Year
            MonthDay.of(1, 6), MonthDay.of(1, 7), // Epiphany, Saint John
            MonthDay.of(1, 24), // Union Day
            MonthDay.of(5, 1), // Labour Day
            MonthDay.of(6, 1), // Children's Day
            MonthDay.of(8, 15), // Assumption
            MonthDay.of(11, 30), // Saint Andrew
            MonthDay.of(12, 1), // National Day
            MonthDay.of(12, 25), MonthDay.of(12, 26)); // Christmas

    private PublicHolidays() {
    }

    public static boolean isHoliday(LocalDate day) {
        if (FIXED.contains(MonthDay.from(day))) {
            return true;
        }
        LocalDate easter = orthodoxEaster(day.getYear());
        // Good Friday, Easter Sunday and Monday, Pentecost Sunday and Monday.
        return day.equals(easter.minusDays(2)) || day.equals(easter) || day.equals(easter.plusDays(1))
                || day.equals(easter.plusDays(49)) || day.equals(easter.plusDays(50));
    }

    /** Orthodox Easter: Meeus' Julian algorithm, moved to the Gregorian calendar (13 days, 1900-2099). */
    static LocalDate orthodoxEaster(int year) {
        int a = year % 4;
        int b = year % 7;
        int c = year % 19;
        int d = (19 * c + 15) % 30;
        int e = (2 * a + 4 * b - d + 34) % 7;
        int month = (d + e + 114) / 31;
        int day = (d + e + 114) % 31 + 1;
        return LocalDate.of(year, month, day).plusDays(13);
    }
}
