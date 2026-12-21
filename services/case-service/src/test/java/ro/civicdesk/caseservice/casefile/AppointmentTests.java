package ro.civicdesk.caseservice.casefile;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.hasItem;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.startsWith;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZonedDateTime;
import java.time.temporal.TemporalAdjusters;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

import com.jayway.jsonpath.JsonPath;

import ro.civicdesk.caseservice.appointment.PublicHolidays;
import ro.civicdesk.caseservice.config.TimeConfig;

/** Counter appointments (ADR 0029): free slots, no double booking even under concurrency, the clerks' day. */
class AppointmentTests extends CaseTestSupport {

    /** A working day a week or two ahead, so every slot is bookable whenever the suite runs. */
    private static LocalDate day(DayOfWeek dayOfWeek) {
        LocalDate day = LocalDate.now(TimeConfig.ROMANIA).plusDays(7).with(TemporalAdjusters.next(dayOfWeek));
        while (PublicHolidays.isHoliday(day)) {
            day = day.plusWeeks(1);
        }
        return day;
    }

    private static String at(LocalDate day, int hour, int minute) {
        return ZonedDateTime.of(day, LocalTime.of(hour, minute), TimeConfig.ROMANIA).toInstant().toString();
    }

    private ResultActions book(RequestPostProcessor who, String department, String startsAt, String extra)
            throws Exception {
        return action(post("/api/appointments"), who,
                "{\"department\": \"%s\", \"startsAt\": \"%s\"%s}".formatted(department, startsAt, extra));
    }

    @Test
    void bookingTakesTheLowestFreeDeskUntilTheSlotIsFull() throws Exception {
        LocalDate tuesday = day(DayOfWeek.TUESDAY);
        String ten = at(tuesday, 10, 0);
        RequestPostProcessor ana = user("citizen.appt1", "CITIZEN");
        RequestPostProcessor dan = user("citizen.appt2", "CITIZEN");
        RequestPostProcessor eva = user("citizen.appt3", "CITIZEN");

        mockMvc.perform(get("/api/public/appointments/slots").param("department", "TAX").param("date", tuesday.toString()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$", hasSize(14)))
                .andExpect(jsonPath("$[2].startsAt").value(ten))
                .andExpect(jsonPath("$[2].free").value(2));

        String first = book(ana, "TAX", ten, ", \"topic\": \"Plata impozitului\"").andExpect(status().isCreated())
                .andExpect(jsonPath("$.desk").value(1))
                .andExpect(jsonPath("$.reference").value(startsWith("P-")))
                .andExpect(jsonPath("$.status").value("BOOKED"))
                .andReturn().getResponse().getContentAsString();
        book(dan, "TAX", ten, "").andExpect(status().isCreated()).andExpect(jsonPath("$.desk").value(2));
        book(eva, "TAX", ten, "").andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("SLOT_FULL"));
        book(ana, "URBANISM", ten, "").andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("ALREADY_BOOKED"));
        mockMvc.perform(get("/api/public/appointments/slots").param("department", "TAX").param("date", tuesday.toString()))
                .andExpect(jsonPath("$[2].free").value(0))
                .andExpect(jsonPath("$[2].citizenName").doesNotExist());

        // Cancelling frees the desk for someone else.
        String id = JsonPath.read(first, "$.id");
        action(post("/api/appointments/{id}/cancel", id), dan, null).andExpect(status().isNotFound());
        action(post("/api/appointments/{id}/cancel", id), ana, null).andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("CANCELLED"));
        book(eva, "TAX", ten, "").andExpect(status().isCreated()).andExpect(jsonPath("$.desk").value(1));
        mockMvc.perform(get("/api/appointments").with(ana))
                .andExpect(jsonPath("$", hasSize(1)))
                .andExpect(jsonPath("$[0].status").value("CANCELLED"));
    }

    @Test
    void concurrentBookingsNeverShareADesk() throws Exception {
        String eleven = at(day(DayOfWeek.WEDNESDAY), 11, 0);
        List<Callable<MvcResult>> attempts = new ArrayList<>();
        for (int i = 0; i < 8; i++) {
            RequestPostProcessor citizen = user("citizen.rush" + i, "CITIZEN");
            attempts.add(() -> book(citizen, "URBANISM", eleven, "").andReturn());
        }
        List<Integer> statuses = new ArrayList<>();
        List<Integer> desks = new ArrayList<>();
        try (ExecutorService pool = Executors.newFixedThreadPool(8)) {
            for (Future<MvcResult> result : pool.invokeAll(attempts)) {
                var response = result.get().getResponse();
                statuses.add(response.getStatus());
                if (response.getStatus() == 201) {
                    desks.add(JsonPath.read(response.getContentAsString(), "$.desk"));
                }
            }
        }

        assertThat(statuses).filteredOn(s -> s == 201).hasSize(2);
        assertThat(statuses).filteredOn(s -> s == 409).hasSize(6);
        assertThat(desks).containsExactlyInAnyOrder(1, 2);
    }

    @Test
    void parallelBookingsOfOneCitizenStopAtTheLimit() throws Exception {
        RequestPostProcessor citizen = user("citizen.hoarder", "CITIZEN");
        LocalDate friday = day(DayOfWeek.FRIDAY);
        List<Callable<MvcResult>> attempts = new ArrayList<>();
        for (int hour = 9; hour < 16; hour++) {
            String startsAt = at(friday, hour, 0);
            attempts.add(() -> book(citizen, "TAX", startsAt, "").andReturn());
        }
        List<Integer> statuses = new ArrayList<>();
        try (ExecutorService pool = Executors.newFixedThreadPool(attempts.size())) {
            for (Future<MvcResult> result : pool.invokeAll(attempts)) {
                statuses.add(result.get().getResponse().getStatus());
            }
        }

        assertThat(statuses).filteredOn(s -> s == 201).hasSize(3);
        assertThat(statuses).filteredOn(s -> s == 409).hasSize(attempts.size() - 3);
    }

    @Test
    void onlyOpenSlotsOfKnownDepartmentsAndOwnRequestsCanBeBooked() throws Exception {
        RequestPostProcessor citizen = user("citizen.appt4", "CITIZEN");
        LocalDate thursday = day(DayOfWeek.THURSDAY);
        LocalDate saturday = day(DayOfWeek.SATURDAY);

        book(citizen, "TAX", at(saturday, 10, 0), "").andExpect(status().isUnprocessableContent())
                .andExpect(jsonPath("$.errors[0].field").value("startsAt"))
                .andExpect(jsonPath("$.errors[0].code").value("SLOT_UNAVAILABLE"));
        book(citizen, "TAX", at(thursday, 10, 15), "").andExpect(jsonPath("$.errors[0].code").value("SLOT_UNAVAILABLE"));
        book(citizen, "TAX", at(thursday, 16, 0), "").andExpect(jsonPath("$.errors[0].code").value("SLOT_UNAVAILABLE"));
        book(citizen, "TAX", at(LocalDate.now(TimeConfig.ROMANIA).minusDays(1), 10, 0), "")
                .andExpect(jsonPath("$.errors[0].code").value("SLOT_UNAVAILABLE"));
        book(citizen, "PARKING", at(thursday, 10, 0), "").andExpect(jsonPath("$.errors[0].field").value("department"));
        UUID someoneElses = submitTax(user("citizen.appt5", "CITIZEN"));
        book(citizen, "TAX", at(thursday, 10, 0), ", \"caseId\": \"%s\"".formatted(someoneElses))
                .andExpect(jsonPath("$.errors[0].code").value("UNKNOWN_CASE"));
        book(staff("clerk.appt", "TAX", "CLERK"), "TAX", at(thursday, 10, 0), "").andExpect(status().isForbidden());
        mockMvc.perform(get("/api/public/appointments/slots").param("department", "TAX").param("date", saturday.toString()))
                .andExpect(jsonPath("$", hasSize(0)));
        mockMvc.perform(get("/api/public/appointments/days")).andExpect(status().isOk())
                .andExpect(jsonPath("$", hasItem(thursday.toString())))
                .andExpect(jsonPath("$", not(hasItem(saturday.toString()))));

        for (int hour = 9; hour < 12; hour++) {
            book(citizen, "PUBLIC_WORKS", at(thursday, hour, 30), "").andExpect(status().isCreated());
        }
        book(citizen, "PUBLIC_WORKS", at(thursday, 13, 0), "").andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("TOO_MANY_APPOINTMENTS"));
    }

    @Test
    void clerksSeeTheDayOfTheirDepartmentsWithTheRequest() throws Exception {
        RequestPostProcessor citizen = user("citizen.appt6", "CITIZEN");
        LocalDate friday = day(DayOfWeek.FRIDAY);
        UUID request = submitTax(citizen);
        book(citizen, "TAX", at(friday, 14, 30), ", \"caseId\": \"%s\", \"topic\": \"Original\"".formatted(request))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.registrationNumber").value(startsWith("CD-")));

        mockMvc.perform(get("/api/back-office/appointments").with(staff("clerk.taxe2", "TAX", "CLERK"))
                        .param("date", friday.toString()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[?(@.citizenName == 'Test citizen.appt6')].topic").value("Original"))
                .andExpect(jsonPath("$[?(@.citizenName == 'Test citizen.appt6')].registrationNumber")
                        .value(contains(startsWith("CD-"))));
        mockMvc.perform(get("/api/back-office/appointments").with(staff("clerk.urb2", "URBANISM", "CLERK"))
                        .param("date", friday.toString()))
                .andExpect(jsonPath("$[?(@.citizenName == 'Test citizen.appt6')]", hasSize(0)));

        // Data rights (ADR 0023): the export lists them, erasure deletes them.
        mockMvc.perform(get("/api/me/export").with(citizen))
                .andExpect(jsonPath("$.appointments", hasSize(1)))
                .andExpect(jsonPath("$.appointments[0].topic").value("Original"));
        action(post("/api/me/erasure"), citizen, null).andExpect(status().isOk());
        mockMvc.perform(get("/api/back-office/appointments").with(staff("clerk.taxe2", "TAX", "CLERK"))
                        .param("date", friday.toString()))
                .andExpect(jsonPath("$[?(@.citizenName == 'Test citizen.appt6')]", hasSize(0)));
    }
}
