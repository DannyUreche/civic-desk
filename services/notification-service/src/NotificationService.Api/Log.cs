namespace NotificationService.Api;

/// <summary>Source-generated log messages (no boxing or formatting when the level is disabled).</summary>
internal static partial class Log
{
    [LoggerMessage(Level = LogLevel.Information, Message = "Event {EventId} already processed; skipped")]
    public static partial void EventAlreadyProcessed(this ILogger logger, Guid eventId);

    [LoggerMessage(Level = LogLevel.Information, Message = "Consuming {Queue}")]
    public static partial void Consuming(this ILogger logger, string queue);

    [LoggerMessage(Level = LogLevel.Warning, Message = "RabbitMQ unavailable; retrying in 5 seconds")]
    public static partial void BrokerUnavailable(this ILogger logger, Exception exception);

    [LoggerMessage(Level = LogLevel.Error, Message = "Could not handle message {MessageId}; sent to the dead-letter queue")]
    public static partial void MessageDeadLettered(this ILogger logger, Exception exception, string? messageId);

    [LoggerMessage(Level = LogLevel.Warning, Message = "Attempt {Attempt} at message {MessageId} failed; trying again")]
    public static partial void MessageRetrying(this ILogger logger, Exception exception, string? messageId, int attempt);

    [LoggerMessage(Level = LogLevel.Warning, Message = "Email dispatch run failed")]
    public static partial void DispatchFailed(this ILogger logger, Exception exception);

    [LoggerMessage(Level = LogLevel.Error, Message = "Email of notification {Id} failed permanently")]
    public static partial void EmailFailed(this ILogger logger, Exception exception, Guid id);

    [LoggerMessage(Level = LogLevel.Information, Message = "Account erased: {Count} notifications deleted")]
    public static partial void AccountErased(this ILogger logger, int count);
}
