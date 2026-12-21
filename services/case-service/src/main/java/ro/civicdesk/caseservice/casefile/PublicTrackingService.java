package ro.civicdesk.caseservice.casefile;

import java.net.InetAddress;
import java.net.UnknownHostException;
import java.time.Instant;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.regex.Pattern;

import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;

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

    /** Format of {@link RegistrationNumberGenerator}: anything else cannot exist and is not remembered. */
    private static final Pattern REGISTRATION_NUMBER = Pattern.compile("CD-\\d{4}-\\d{6}");
    /** {@link AccessCodeGenerator} codes: a code that cannot exist costs no BCrypt comparison. */
    private static final Pattern ACCESS_CODE = Pattern.compile("[A-Z0-9]{8}");
    private static final Pattern IPV4 = Pattern.compile("\\d{1,3}(\\.\\d{1,3}){3}");
    private static final Pattern IPV6 = Pattern.compile("[0-9A-F:][0-9A-F:.]{1,44}", Pattern.CASE_INSENSITIVE);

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

    /**
     * Not one transaction: each read takes its own, so no database connection waits while BCrypt checks the code
     * (tens of milliseconds by design) and slow guesses cannot drain the pool.
     */
    public PublicCaseStatus track(TrackRequest request, String clientAddress) {
        String number = normalize(request.registrationNumber());
        String code = normalize(request.accessCode());
        if (!limiter.tryAcquire(clientKey(clientAddress), AttemptLimiter.MAX_PER_CLIENT)) {
            throw tooManyAttempts();
        }
        // Same answer for a malformed or unknown number and a wrong code: nothing can be learned by probing.
        if (!REGISTRATION_NUMBER.matcher(number).matches()) {
            throw noMatch();
        }
        String caseKey = "case:" + number;
        if (limiter.isBlocked(caseKey, AttemptLimiter.MAX_FAILURES_PER_CASE)) {
            throw tooManyAttempts();
        }

        Optional<CaseFile> found = cases.findByRegistrationNumber(number);
        String hash = found.map(CaseFile::getAccessCodeHash).orElse(dummyHash);
        boolean matches = ACCESS_CODE.matcher(code).matches() && passwordEncoder.matches(code, hash);
        if (found.isEmpty() || !matches) {
            limiter.record(caseKey);
            throw noMatch();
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

    /**
     * Key of the per-client limit. IPv6 clients are counted per /64, the block one subscriber usually holds,
     * so rotating addresses inside it gives no fresh attempts. Anything that is not an address literal
     * (only a misconfigured proxy could send one) shares a single key.
     */
    static String clientKey(String address) {
        String value = address == null ? "" : address.strip();
        if (IPV4.matcher(value).matches()) {
            return "client:" + value;
        }
        if (value.indexOf(':') >= 0 && IPV6.matcher(value).matches()) {
            try {
                // Starts with a hex digit or ':' and holds a ':': parsed as a literal, never looked up in DNS.
                InetAddress parsed = InetAddress.getByName(value);
                byte[] bytes = parsed.getAddress();
                return bytes.length == 16
                        ? "client:" + HexFormat.of().formatHex(bytes, 0, 8) + "::/64"
                        : "client:" + parsed.getHostAddress();
            } catch (UnknownHostException e) {
                // Not a valid literal: falls through to the shared key.
            }
        }
        return "client:other";
    }

    private static TooManyRequestsException tooManyAttempts() {
        return new TooManyRequestsException("Too many attempts. Please try again later.");
    }

    private static NotFoundException noMatch() {
        return new NotFoundException("No request matches this registration number and access code");
    }

    private static String normalize(String value) {
        return value == null ? "" : value.strip().toUpperCase(Locale.ROOT);
    }
}
