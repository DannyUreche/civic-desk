package ro.civicdesk.caseservice.requesttype;

import java.math.BigDecimal;
import java.time.Clock;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Pattern;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import ro.civicdesk.caseservice.common.ApiExceptions.ConflictException;
import ro.civicdesk.caseservice.common.ApiExceptions.NotFoundException;
import ro.civicdesk.caseservice.common.ApiExceptions.ValidationException;
import ro.civicdesk.caseservice.common.FieldError;
import ro.civicdesk.caseservice.common.LocalizedText;
import ro.civicdesk.caseservice.requesttype.schema.FormSchema;
import ro.civicdesk.caseservice.requesttype.schema.RequiredDocument;
import ro.civicdesk.caseservice.requesttype.schema.SchemaDefinitionValidator;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

@Service
public class RequestTypeService {

    private static final Pattern CODE = Pattern.compile("^[A-Z][A-Z0-9_]{2,63}$");
    private static final Pattern DEPARTMENT = Pattern.compile("^[A-Z][A-Z0-9_]{1,63}$");
    private static final Pattern PROCESS_KEY = Pattern.compile("^[a-zA-Z][a-zA-Z0-9_-]{1,99}$");
    private static final TypeReference<List<RequiredDocument>> DOCUMENT_LIST = new TypeReference<>() { };

    private final RequestTypeRepository repository;
    private final SchemaDefinitionValidator schemaValidator;
    private final JsonMapper jsonMapper;
    private final Clock clock;

    public RequestTypeService(RequestTypeRepository repository, SchemaDefinitionValidator schemaValidator,
            JsonMapper jsonMapper, Clock clock) {
        this.repository = repository;
        this.schemaValidator = schemaValidator;
        this.jsonMapper = jsonMapper;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public List<RequestTypeResponse> listActive() {
        return repository.findByActiveTrueOrderByNameRo().stream().map(this::toResponse).toList();
    }

    @Transactional(readOnly = true)
    public List<RequestTypeResponse> listAll() {
        return repository.findAllByOrderByNameRo().stream().map(this::toResponse).toList();
    }

    /** Public lookup: inactive types are hidden. */
    @Transactional(readOnly = true)
    public RequestTypeResponse getActive(String code) {
        return repository.findById(code)
                .filter(RequestType::isActive)
                .map(this::toResponse)
                .orElseThrow(() -> new NotFoundException("Request type " + code + " not found"));
    }

    @Transactional(readOnly = true)
    public RequestType getActiveEntity(String code) {
        return repository.findById(code)
                .filter(RequestType::isActive)
                .orElseThrow(() -> new NotFoundException("Request type " + code + " not found"));
    }

    @Transactional
    public RequestTypeResponse create(RequestTypeRequest request) {
        validate(request);
        if (repository.existsById(request.code())) {
            throw new ConflictException("ALREADY_EXISTS", "Request type " + request.code() + " already exists");
        }
        RequestType type = new RequestType(request.code(), clock.instant());
        apply(type, request);
        return toResponse(repository.saveAndFlush(type));
    }

    @Transactional
    public RequestTypeResponse update(String code, RequestTypeRequest request) {
        validate(request);
        if (!code.equals(request.code())) {
            throw new ValidationException(List.of(new FieldError("code", "CANNOT_CHANGE")));
        }
        RequestType type = repository.findById(code)
                .orElseThrow(() -> new NotFoundException("Request type " + code + " not found"));
        if (request.version() == null || request.version() != type.getVersion()) {
            throw new ConflictException("STALE_VERSION",
                    "The request type was changed by someone else. Reload and try again.");
        }
        apply(type, request);
        return toResponse(repository.saveAndFlush(type));
    }

    public FormSchema formSchemaOf(RequestType type) {
        return jsonMapper.readValue(type.getFormSchema(), FormSchema.class);
    }

    public List<RequiredDocument> requiredDocumentsOf(RequestType type) {
        return jsonMapper.readValue(type.getRequiredDocuments(), DOCUMENT_LIST);
    }

    private void apply(RequestType type, RequestTypeRequest request) {
        type.update(request,
                jsonMapper.writeValueAsString(request.formSchema()),
                jsonMapper.writeValueAsString(request.requiredDocuments() == null ? List.of() : request.requiredDocuments()),
                clock.instant());
    }

    private void validate(RequestTypeRequest request) {
        List<FieldError> errors = new ArrayList<>();
        if (request.code() == null || !CODE.matcher(request.code()).matches()) {
            errors.add(new FieldError("code", "INVALID_CODE"));
        }
        if (request.name() == null || !request.name().isComplete()) {
            errors.add(new FieldError("name", "MISSING_TRANSLATION"));
        }
        if (request.department() == null || !DEPARTMENT.matcher(request.department()).matches()) {
            errors.add(new FieldError("department", "INVALID_CODE"));
        }
        if (request.slaDays() < 1 || request.slaDays() > 365) {
            errors.add(new FieldError("slaDays", "OUT_OF_RANGE"));
        }
        if (request.fee() == null || request.fee().signum() < 0 || request.fee().compareTo(BigDecimal.valueOf(100_000)) > 0) {
            errors.add(new FieldError("fee", "OUT_OF_RANGE"));
        }
        if (request.processKey() == null || !PROCESS_KEY.matcher(request.processKey()).matches()) {
            errors.add(new FieldError("processKey", "INVALID_CODE"));
        }
        errors.addAll(schemaValidator.validate(request.formSchema(), request.requiredDocuments()));
        if (!errors.isEmpty()) {
            throw new ValidationException(errors);
        }
    }

    private RequestTypeResponse toResponse(RequestType type) {
        return new RequestTypeResponse(
                type.getCode(),
                new LocalizedText(type.getNameRo(), type.getNameEn()),
                new LocalizedText(type.getDescriptionRo(), type.getDescriptionEn()),
                type.getDepartment(),
                type.getSlaDays(),
                type.getFeeAmount(),
                type.getProcessKey(),
                formSchemaOf(type),
                requiredDocumentsOf(type),
                type.isActive(),
                type.getVersion());
    }
}
