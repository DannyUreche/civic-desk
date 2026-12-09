using NotificationService.Api.Events;

namespace NotificationService.Api.Tests.Infrastructure;

/// <summary>Builds case events shaped like case-service's outbox payload.</summary>
public static class TestEvents
{
    public static CaseEventMessage Case(
        string eventType,
        string applicantId = "citizen-1",
        string? applicantEmail = "ion@example.com",
        string department = "TAX",
        Person? assignee = null,
        string? message = null,
        Guid? caseId = null) => new(
        EventId: Guid.NewGuid(),
        EventType: eventType,
        OccurredAt: DateTimeOffset.UtcNow,
        CaseId: caseId ?? Guid.NewGuid(),
        RegistrationNumber: "CD-2026-000042",
        RequestTypeCode: "TAX_CERTIFICATE",
        RequestTypeName: new LocalizedText("Certificat fiscal", "Tax certificate"),
        Department: department,
        FromStatus: null,
        Status: "IN_REVIEW",
        SlaDueAt: new DateTimeOffset(2026, 12, 20, 10, 0, 0, TimeSpan.Zero),
        VisibleToApplicant: true,
        Message: message,
        Actor: new Person("clerk-1", "Clerk One"),
        Applicant: new Applicant(applicantId, "Ion Popescu", applicantEmail),
        Assignee: assignee);
}
