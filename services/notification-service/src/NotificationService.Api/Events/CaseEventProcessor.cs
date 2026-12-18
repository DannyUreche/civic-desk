using Microsoft.EntityFrameworkCore;
using Npgsql;
using NotificationService.Api.Live;
using NotificationService.Api.Notifications;

namespace NotificationService.Api.Events;

/// <summary>
/// Stores the notifications of one event and marks the event processed, in one transaction:
/// a redelivered event hits the processed_event primary key and changes nothing (ADR 0012).
/// </summary>
public sealed class CaseEventProcessor(
    NotificationsDbContext db, LiveFeed live, TimeProvider time, ILogger<CaseEventProcessor> log)
{
    /// <returns>false when the event had already been processed.</returns>
    public async Task<bool> HandleAsync(CaseEventMessage message, CancellationToken ct)
    {
        if (await db.ProcessedEvents.AnyAsync(p => p.EventId == message.EventId, ct))
        {
            log.EventAlreadyProcessed(message.EventId);
            return false;
        }

        var now = time.GetUtcNow();
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        db.ProcessedEvents.Add(new ProcessedEvent { EventId = message.EventId, EventType = message.EventType, ProcessedAt = now });
        var notifications = NotificationComposer.Compose(message, now).ToList();
        db.Notifications.AddRange(notifications);
        try
        {
            await db.SaveChangesAsync(ct);
            await transaction.CommitAsync(ct);
            // Only after the commit: a browser that reacts by reloading the inbox must find the rows (ADR 0026).
            live.Publish(notifications);
            return true;
        }
        catch (DbUpdateException ex) when (ex.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation })
        {
            // Two deliveries of the same event raced: the other one won.
            await transaction.RollbackAsync(ct);
            db.ChangeTracker.Clear();
            return false;
        }
    }
}
