package ro.civicdesk.caseservice.appointment;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import ro.civicdesk.caseservice.appointment.AppointmentService.Appointment;
import ro.civicdesk.caseservice.appointment.AppointmentService.BookingRequest;
import ro.civicdesk.caseservice.appointment.AppointmentService.CounterAppointment;
import ro.civicdesk.caseservice.appointment.AppointmentService.Slot;
import ro.civicdesk.caseservice.common.CurrentUser;

/** Counter appointments (ADR 0029): public free slots, citizens' bookings, the clerks' day (roles in SecurityConfig). */
@RestController
class AppointmentController {

    private final AppointmentService appointments;

    AppointmentController(AppointmentService appointments) {
        this.appointments = appointments;
    }

    /** The days with a bookable slot, so the page never offers a holiday (the rules live only here). */
    @GetMapping("/api/public/appointments/days")
    List<LocalDate> days() {
        return appointments.openDays();
    }

    @GetMapping("/api/public/appointments/slots")
    List<Slot> slots(@RequestParam String department,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date) {
        return appointments.slots(department, date);
    }

    @PostMapping("/api/appointments")
    @ResponseStatus(HttpStatus.CREATED)
    Appointment book(JwtAuthenticationToken auth, @RequestBody BookingRequest request) {
        return appointments.book(CurrentUser.from(auth), request);
    }

    @GetMapping("/api/appointments")
    List<Appointment> mine(JwtAuthenticationToken auth) {
        return appointments.mine(CurrentUser.from(auth));
    }

    @PostMapping("/api/appointments/{id}/cancel")
    Appointment cancel(JwtAuthenticationToken auth, @PathVariable UUID id) {
        return appointments.cancel(CurrentUser.from(auth), id);
    }

    @GetMapping("/api/back-office/appointments")
    List<CounterAppointment> day(JwtAuthenticationToken auth,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date) {
        return appointments.day(CurrentUser.from(auth), date);
    }
}
