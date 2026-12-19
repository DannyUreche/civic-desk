package ro.civicdesk.caseservice.common;

import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.orm.ObjectOptimisticLockingFailureException;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;

import ro.civicdesk.caseservice.common.ApiExceptions.ConflictException;
import ro.civicdesk.caseservice.common.ApiExceptions.NotFoundException;
import ro.civicdesk.caseservice.common.ApiExceptions.ValidationException;
import ro.civicdesk.caseservice.document.HttpDocumentClient;

/** Maps business exceptions to Problem Details (RFC 9457) with stable error codes. */
@RestControllerAdvice
public class ApiExceptionHandler {

    @ExceptionHandler(NotFoundException.class)
    ProblemDetail notFound(NotFoundException ex) {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.NOT_FOUND, ex.getMessage());
        problem.setProperty("code", "NOT_FOUND");
        return problem;
    }

    @ExceptionHandler(ConflictException.class)
    ProblemDetail conflict(ConflictException ex) {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT, ex.getMessage());
        problem.setProperty("code", ex.code());
        return problem;
    }

    @ExceptionHandler(ObjectOptimisticLockingFailureException.class)
    ProblemDetail staleVersion(ObjectOptimisticLockingFailureException ex) {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT,
                "The resource was changed by someone else. Reload and try again.");
        problem.setProperty("code", "STALE_VERSION");
        return problem;
    }

    @ExceptionHandler(HttpDocumentClient.DocumentServiceUnavailableException.class)
    ProblemDetail documentServiceDown(HttpDocumentClient.DocumentServiceUnavailableException ex) {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.SERVICE_UNAVAILABLE,
                "Documents cannot be checked right now. Please try again in a few minutes.");
        problem.setProperty("code", "DOCUMENT_SERVICE_UNAVAILABLE");
        return problem;
    }

    @ExceptionHandler(ApiExceptions.TooManyRequestsException.class)
    ProblemDetail tooManyRequests(ApiExceptions.TooManyRequestsException ex) {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.TOO_MANY_REQUESTS, ex.getMessage());
        problem.setProperty("code", "TOO_MANY_ATTEMPTS");
        return problem;
    }

    /** Unreadable JSON or a missing or mistyped parameter: the same problem format as every other error. */
    @ExceptionHandler({HttpMessageNotReadableException.class, MissingServletRequestParameterException.class,
            MethodArgumentTypeMismatchException.class})
    ProblemDetail malformed(Exception ex) {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.BAD_REQUEST, "The request could not be read.");
        problem.setProperty("code", "MALFORMED_REQUEST");
        return problem;
    }

    @ExceptionHandler(ValidationException.class)
    ProblemDetail validation(ValidationException ex) {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.UNPROCESSABLE_CONTENT, ex.getMessage());
        problem.setProperty("code", "VALIDATION_FAILED");
        problem.setProperty("errors", ex.errors());
        return problem;
    }
}
