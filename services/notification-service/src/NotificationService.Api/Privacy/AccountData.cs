using Microsoft.EntityFrameworkCore;
using NotificationService.Api.Auth;
using NotificationService.Api.Notifications;

namespace NotificationService.Api.Privacy;

/// <summary>A notification addressed to the citizen, with the email sent about it, in their data export.</summary>
public sealed record ExportedNotification(
    string EventType,
    string? RegistrationNumber,
    string TitleRo,
    string TitleEn,
    string BodyRo,
    string BodyEn,
    DateTimeOffset CreatedAt,
    DateTimeOffset? ReadAt,
    string? EmailTo,
    string EmailStatus,
    DateTimeOffset? EmailSentAt);

public sealed record NotificationExport(IReadOnlyList<ExportedNotification> Notifications);

/// <summary>account.erased (ADR 0023): only the user id matters.</summary>
public sealed record AccountErasedMessage(Guid EventId, string EventType, string UserId);

/// <summary>The citizen's data held by notification-service: a copy, and erasure on <c>account.erased</c> (ADR 0023).</summary>
public static class AccountDataEndpoints
{
    public static void MapAccountDataEndpoints(this IEndpointRouteBuilder app) =>
        app.MapGet("/api/me/export", Export).RequireAuthorization();

    private static async Task<NotificationExport> Export(HttpContext http, NotificationsDbContext db, CancellationToken ct)
    {
        var me = http.User.UserId();
        var items = await db.Notifications.AsNoTracking()
            .Where(n => n.RecipientUserId == me)
            .OrderBy(n => n.CreatedAt)
            .Select(n => new ExportedNotification(
                n.EventType, n.RegistrationNumber, n.TitleRo, n.TitleEn, n.BodyRo, n.BodyEn, n.CreatedAt,
                db.Reads.Where(r => r.NotificationId == n.Id && r.UserId == me).Select(r => (DateTimeOffset?)r.ReadAt).FirstOrDefault(),
                n.EmailTo, n.EmailStatus.ToString(), n.EmailSentAt))
            .ToListAsync(ct);
        return new NotificationExport(items);
    }
}

/// <summary>
/// Deletes the notifications addressed to a citizen who erased their account (emails included) and their read
/// marks on department notifications. Deleting twice deletes nothing more, so redelivery is harmless.
/// </summary>
public sealed class AccountEraser(NotificationsDbContext db, ILogger<AccountEraser> log)
{
    public async Task EraseAsync(string userId, CancellationToken ct)
    {
        var own = db.Notifications.Where(n => n.RecipientUserId == userId).Select(n => n.Id);
        await db.Reads.Where(r => r.UserId == userId || own.Contains(r.NotificationId)).ExecuteDeleteAsync(ct);
        var deleted = await db.Notifications.Where(n => n.RecipientUserId == userId).ExecuteDeleteAsync(ct);
        log.AccountErased(deleted);
    }
}
