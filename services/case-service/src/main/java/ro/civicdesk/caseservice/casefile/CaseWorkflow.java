package ro.civicdesk.caseservice.casefile;

import java.util.HashMap;
import java.util.Map;

import org.flowable.engine.RuntimeService;
import org.flowable.engine.TaskService;
import org.flowable.task.api.Task;
import org.springframework.stereotype.Component;

import ro.civicdesk.caseservice.common.ApiExceptions.ConflictException;
import ro.civicdesk.caseservice.requesttype.RequestType;

/**
 * The only class that talks to the Flowable engine (ADR 0008). Callers change the case status first,
 * then call these methods in the same transaction, so the process and the case cannot disagree.
 */
@Component
class CaseWorkflow {

    static final String REVIEW = "review";
    static final String PROVIDE_INFO = "provideInfo";
    static final String APPROVAL = "approval";

    private final RuntimeService runtime;
    private final TaskService tasks;

    CaseWorkflow(RuntimeService runtime, TaskService tasks) {
        this.runtime = runtime;
        this.tasks = tasks;
    }

    /** Starts the request type's process; the case id is the business key. Returns the instance id. */
    String start(CaseFile c, RequestType type) {
        Map<String, Object> variables = new HashMap<>();
        variables.put("caseId", c.getId().toString());
        variables.put("department", c.getDepartment());
        variables.put("applicantId", c.getApplicantId());
        variables.put("requiresApproval", c.isRequiresApproval());
        variables.put("reviewer", null);
        return runtime.startProcessInstanceByKey(type.getProcessKey(), c.getId().toString(), variables).getId();
    }

    void claimReview(CaseFile c, String userId) {
        tasks.claim(activeTask(c, REVIEW).getId(), userId);
    }

    void releaseReview(CaseFile c) {
        tasks.unclaim(activeTask(c, REVIEW).getId());
    }

    /** decision: APPROVE, REJECT or NEEDS_INFO. The clerk keeps the case when it comes back. */
    void completeReview(CaseFile c, String decision, String clerkId) {
        complete(c, REVIEW, Map.of("reviewDecision", decision, "reviewer", clerkId));
    }

    void completeProvideInfo(CaseFile c) {
        complete(c, PROVIDE_INFO, Map.of());
    }

    /** decision: CONFIRM or RETURN. */
    void completeApproval(CaseFile c, String decision) {
        complete(c, APPROVAL, Map.of("approvalDecision", decision));
    }

    private void complete(CaseFile c, String taskKey, Map<String, Object> variables) {
        tasks.complete(activeTask(c, taskKey).getId(), variables);
    }

    private Task activeTask(CaseFile c, String taskKey) {
        Task task = tasks.createTaskQuery()
                .processInstanceBusinessKey(c.getId().toString())
                .taskDefinitionKey(taskKey)
                .singleResult();
        if (task == null) {
            throw new ConflictException("NO_ACTIVE_TASK", "The case is not waiting for this step");
        }
        return task;
    }
}
