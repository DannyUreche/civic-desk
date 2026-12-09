namespace NotificationService.Api.Notifications;

/// <summary>
/// One in-app notification, addressed either to a user (<see cref="RecipientUserId"/>) or to everyone
/// with <see cref="RecipientRole"/> in <see cref="RecipientDepartment"/>. Texts are stored in both languages.
/// An optional email to the same person is sent later by EmailDispatcher (ADR 0012).
/// </summary>
public sealed class Notification
{
    public Guid Id { get; set; }
    public Guid EventId { get; set; }
    public required string EventType { get; set; }
    public Guid CaseId { get; set; }
    public string? RegistrationNumber { get; set; }

    public string? RecipientUserId { get; set; }
    public string? RecipientDepartment { get; set; }
    public string? RecipientRole { get; set; }

    public required string TitleRo { get; set; }
    public required string TitleEn { get; set; }
    public required string BodyRo { get; set; }
    public required string BodyEn { get; set; }
    /// <summary>Path in the web app, e.g. /citizen/cases/{id}.</summary>
    public required string Link { get; set; }
    public DateTimeOffset CreatedAt { get; set; }

    public string? EmailTo { get; set; }
    public EmailStatus EmailStatus { get; set; }
    public int EmailAttempts { get; set; }
    public string? EmailLastError { get; set; }
    public DateTimeOffset? EmailNextAttemptAt { get; set; }
    public DateTimeOffset? EmailSentAt { get; set; }
}

public enum EmailStatus
{
    None,
    Pending,
    Sent,
    Failed,
}

/// <summary>Read state per user: department notifications are shared, reading them is personal.</summary>
public sealed class NotificationRead
{
    public Guid NotificationId { get; set; }
    public required string UserId { get; set; }
    public DateTimeOffset ReadAt { get; set; }
}

/// <summary>Event ids already handled: makes the consumer idempotent under redelivery (ADR 0012).</summary>
public sealed class ProcessedEvent
{
    public Guid EventId { get; set; }
    public required string EventType { get; set; }
    public DateTimeOffset ProcessedAt { get; set; }
}
