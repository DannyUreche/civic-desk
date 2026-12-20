using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using NotificationService.Api.Auth;

namespace NotificationService.Api.Notifications;

public sealed record NotificationResponse(
    Guid Id,
    string EventType,
    Guid CaseId,
    string? RegistrationNumber,
    string TitleRo,
    string TitleEn,
    string BodyRo,
    string BodyEn,
    string Link,
    DateTimeOffset CreatedAt,
    bool Read);

public sealed record UnreadCount(int Count);

/// <summary>In-app inbox of the current user: their own notifications plus those for their department and role.</summary>
public static class NotificationEndpoints
{
    private const int MaxItems = 50;

    public static void MapNotificationEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/notifications").RequireAuthorization();
        group.MapGet("/", List);
        group.MapGet("/unread-count", CountUnread);
        group.MapPost("/{id:guid}/read", MarkRead);
        group.MapPost("/read-all", MarkAllRead);
    }

    /// <summary>Notifications addressed to this user, directly or through department + role.</summary>
    private static IQueryable<Notification> VisibleTo(this IQueryable<Notification> query, HttpContext http)
    {
        var userId = http.User.UserId();
        var departments = http.User.Departments().ToArray();
        var roles = http.User.Roles().ToArray();
        return query.Where(n => n.RecipientUserId == userId
            || (n.RecipientDepartment != null && departments.Contains(n.RecipientDepartment)
                && n.RecipientRole != null && roles.Contains(n.RecipientRole)));
    }

    private static async Task<Ok<List<NotificationResponse>>> List(
        HttpContext http, NotificationsDbContext db, CancellationToken ct, [FromQuery] bool unreadOnly = false)
    {
        var userId = http.User.UserId();
        var query = db.Notifications.VisibleTo(http);
        if (unreadOnly)
        {
            query = query.Where(n => !db.Reads.Any(r => r.NotificationId == n.Id && r.UserId == userId));
        }

        var items = await query
            .OrderByDescending(n => n.CreatedAt)
            .Take(MaxItems)
            .Select(n => new NotificationResponse(n.Id, n.EventType, n.CaseId, n.RegistrationNumber, n.TitleRo,
                n.TitleEn, n.BodyRo, n.BodyEn, n.Link, n.CreatedAt,
                db.Reads.Any(r => r.NotificationId == n.Id && r.UserId == userId)))
            .ToListAsync(ct);
        return TypedResults.Ok(items);
    }

    private static async Task<Ok<UnreadCount>> CountUnread(HttpContext http, NotificationsDbContext db, CancellationToken ct)
    {
        var userId = http.User.UserId();
        var count = await db.Notifications.VisibleTo(http)
            .CountAsync(n => !db.Reads.Any(r => r.NotificationId == n.Id && r.UserId == userId), ct);
        return TypedResults.Ok(new UnreadCount(count));
    }

    /// <summary>Someone else's notification answers 404. Idempotent.</summary>
    private static async Task<Results<NoContent, NotFound>> MarkRead(
        HttpContext http, Guid id, NotificationsDbContext db, TimeProvider time, CancellationToken ct)
    {
        var userId = http.User.UserId();
        if (!await db.Notifications.VisibleTo(http).AnyAsync(n => n.Id == id, ct))
        {
            return TypedResults.NotFound();
        }

        await MarkReadAsync(db, [id], userId, time.GetUtcNow(), ct);
        return TypedResults.NoContent();
    }

    private static async Task<NoContent> MarkAllRead(
        HttpContext http, NotificationsDbContext db, TimeProvider time, CancellationToken ct)
    {
        var userId = http.User.UserId();
        var now = time.GetUtcNow();
        var unread = await db.Notifications.VisibleTo(http)
            .Where(n => !db.Reads.Any(r => r.NotificationId == n.Id && r.UserId == userId))
            .Select(n => n.Id)
            .ToArrayAsync(ct);
        await MarkReadAsync(db, unread, userId, now, ct);
        return TypedResults.NoContent();
    }

    /// <summary>
    /// One insert that skips what is already read: two tabs, a double click, or a notification opened while "mark all
    /// as read" runs ask for the same row at once, and a check before the insert would let both through.
    /// </summary>
    private static Task<int> MarkReadAsync(
        NotificationsDbContext db, Guid[] ids, string userId, DateTimeOffset now, CancellationToken ct) =>
        db.Database.ExecuteSqlAsync($"""
            INSERT INTO notification_read ("NotificationId", "UserId", "ReadAt")
            SELECT id, {userId}, {now} FROM unnest({ids}) AS id
            ON CONFLICT DO NOTHING
            """, ct);
}
