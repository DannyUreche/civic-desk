# 0008. Case workflow with Flowable, case status owned by the domain

- Status: accepted
- Date: 2026-12-09

## Context

After submission a case is handled by people: a clerk of the right department reviews it, may ask the
citizen for more information (any number of times), proposes a decision, and for some request types
a head of department must approve it. The flow must be visible, changeable and auditable, and clerks
must see a queue of the work waiting for them.

## Decision

- Embed the Flowable 8 process engine in case-service (same PostgreSQL database and same Spring
  transaction manager, tables `ACT_*` managed by Flowable itself, not by Flyway).
- One BPMN process, `civicCase` (`src/main/resources/processes/civic-case.bpmn20.xml`), shared by all
  request types. A request type selects it through `process_key` and switches the approval step on
  with `requires_approval`. User tasks: `review` (candidate group = department), `provideInfo`
  (assignee = the citizen), `approval` (candidate group = department, completed by a head of department).
- The case status stays in `civic_case.status` and changes only through methods of `CaseFile`, which
  reject invalid transitions. `CaseWorkflow` changes the status and completes the matching Flowable task
  in the same transaction, so the two can never disagree.
- Approval follows the four-eyes principle: the head who approves must not be the clerk who proposed it.
- The process key of a request type is validated against the deployed process definitions.

## Alternatives considered

- **A hand-written state machine**: enough for today's flow, but the queue, task assignment, history
  and future changes (escalations, timers, parallel opinions) would all be rebuilt by hand.
- **Status owned by Flowable** (status derived from the active task): every list query would need the
  engine, and a misconfigured process could put a case into an impossible state.
- **A separate Flowable server / REST API**: one more process to run on an 8 GB laptop, and distributed
  transactions between it and case-service.
- **One BPMN file per request type**: duplicated flows for the three MVP types that differ only by the
  approval step.

## Consequences

- Flowable creates about 50 tables in `case_db` and adds a few seconds to start-up.
- The async executor is off for now (no timers or async steps yet); it is switched on when a step
  needs it (AI pre-check in phase 5).
- Changing the flow means deploying a new process version; running cases keep the version they
  started with.
