package ro.civicdesk.caseservice.casefile;

import java.time.Instant;
import java.util.List;
import java.util.Locale;
import java.util.Optional;

import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import ro.civicdesk.caseservice.common.ApiExceptions.NotFoundException;
import ro.civicdesk.caseservice.common.ApiExceptions.TooManyRequestsException;
import ro.civicdesk.caseservice.common.LocalizedText;
import ro.civicdesk.caseservice.requesttype.RequestTypeRepository;

/**
 * Status of a case for someone without an account (a relative at the counter, a printed receipt):
 * registration number + access code. Shows progress only, never form data, names or messages.
 */
@Service
public class PublicTrackingService {


    private final CaseFileRepository cases;
    private final CaseEventRepository events;
    private final RequestTypeRepository requestTypes;
    private final PasswordEncoder passwordEncoder;
    private final AttemptLimiter limiter;
    /** Compared when the number is unknown, so both failures take the same BCrypt time. */
    private final String dummyHash;

    PublicTrackingService(CaseFileRepository cases, CaseEventRepository events, RequestTypeRepository requestTypes,
            PasswordEncoder passwordEncoder, AttemptLimiter limiter) {
        this.cases = cases;
        this.events = events;
        this.requestTypes = requestTypes;
        this.passwordEncoder = passwordEncoder;
        this.limiter = limiter;
        this.dummyHash = passwordEncoder.encode("unknown-registration-number");
    }

    public record TrackRequest(String registrationNumber, String accessCode) {
    }

    public record PublicStep(CaseEvent.Type type, CaseStatus status, Instant at) {
    }

    public record PublicCaseStatus(
            String registrationNumber,
            LocalizedText requestTypeName,
            CaseStatus status,
            Instant submittedAt,
            Instant slaDueAt,
            Instant closedAt,
            List<PublicStep> steps) {
    }

    @Transactional(readOnly = true)
    public PublicCaseStatus track(TrackRequest request, String clientAddress) {
        String number = normalize(request.registrationNumber());
        String code = normalize(request.accessCode());
        if (!limiter.tryAcquire("client:" + clientAddress, AttemptLimiter.MAX_PER_CLIENT)
                || limiter.isBlocked("case:" + number, AttemptLimiter.MAX_FAILURES_PER_CASE)) {
            throw new TooManyRequestsException("Too many attempts. Please try again later.");
        }

        Optional<CaseFile> found = number.isEmpty() ? Optional.empty() : cases.findByRegistrationNumber(number);
        String hash = found.map(CaseFile::getAccessCodeHash).orElse(dummyHash);
        boolean matches = !code.isEmpty() && passwordEncoder.matches(code, hash);
        if (found.isEmpty() || !matches) {
            limiter.record("case:" + number);
            // Same answer for an unknown number and a wrong code: nothing can be learned by probing.
            throw new NotFoundException("No request matches this registration number and access code");
        }

        CaseFile c = found.get();
        var type = requestTypes.findById(c.getRequestTypeCode()).orElseThrow();
        List<PublicStep> steps = events.findByCaseIdOrderByIdAsc(c.getId()).stream()
                .filter(CaseEvent::isVisibleToApplicant)
                .filter(e -> e.getEventType() != CaseEvent.Type.CREATED && e.getEventType() != CaseEvent.Type.PAYMENT_COMPLETED)
                .map(e -> new PublicStep(e.getEventType(), e.getToStatus(), e.getCreatedAt()))
                .toList();
        return new PublicCaseStatus(c.getRegistrationNumber(), new LocalizedText(type.getNameRo(), type.getNameEn()),
                c.getStatus(), c.getSubmittedAt(), c.getSlaDueAt(), c.getClosedAt(), steps);
    }

    private static String normalize(String value) {
        return value == null ? "" : value.strip().toUpperCase(Locale.ROOT);
    }
}
