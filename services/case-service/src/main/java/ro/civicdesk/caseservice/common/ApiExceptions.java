package ro.civicdesk.caseservice.common;

import java.util.List;

/** Business exceptions translated to RFC 9457 problem responses by {@link ApiExceptionHandler}. */
public final class ApiExceptions {

    private ApiExceptions() {
    }

    public static class NotFoundException extends RuntimeException {
        public NotFoundException(String message) {
            super(message);
        }
    }

    /** The request is well-formed but the current state does not allow it (HTTP 409). */
    public static class ConflictException extends RuntimeException {
        private final String code;

        public ConflictException(String code, String message) {
            super(message);
            this.code = code;
        }

        public String code() {
            return code;
        }
    }

    /** One or more fields are invalid (HTTP 422). */
    public static class ValidationException extends RuntimeException {
        private final transient List<FieldError> errors;

        public ValidationException(List<FieldError> errors) {
            super("Validation failed");
            this.errors = List.copyOf(errors);
        }

        public List<FieldError> errors() {
            return errors;
        }
    }
}
