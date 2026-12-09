namespace NotificationService.Api.Events;

/// <summary>Payload published by case-service's outbox (ADR 0011). Unknown fields are ignored.</summary>
public sealed record CaseEventMessage(
    Guid EventId,
    string EventType,
    DateTimeOffset OccurredAt,
    Guid CaseId,
    string? RegistrationNumber,
    string RequestTypeCode,
    LocalizedText RequestTypeName,
    string Department,
    string? FromStatus,
    string Status,
    DateTimeOffset? SlaDueAt,
    bool VisibleToApplicant,
    string? Message,
    Person Actor,
    Applicant Applicant,
    Person? Assignee);

public sealed record LocalizedText(string Ro, string En);

public sealed record Person(string Id, string Name);

public sealed record Applicant(string Id, string Name, string? Email);
