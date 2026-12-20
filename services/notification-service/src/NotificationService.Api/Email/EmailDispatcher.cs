using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;
using NotificationService.Api.Configuration;
using NotificationService.Api.Notifications;
using NotificationService.Api.Observability;

namespace NotificationService.Api.Email;

/// <summary>
/// Sends pending emails outside the message consumer, so a slow or failing mail server never blocks
/// the queue (ADR 0012). Retries with exponential backoff, then marks the email Failed. Several instances may run
/// (replicas, or the old pod during a rolling update): each email is claimed by locking its row while it is sent.
/// </summary>
public sealed class EmailDispatcher(
    IServiceScopeFactory scopes, IOptions<EmailOptions> options, TimeProvider time, ILogger<EmailDispatcher> log)
    : BackgroundService
{
    private const int Batch = 20;

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(options.Value.DispatchInterval, time);
        do
        {
            try
            {
                await DispatchPendingAsync(stoppingToken);
            }
            catch (Exception ex) when (!stoppingToken.IsCancellationRequested)
            {
                log.DispatchFailed(ex);
            }
        }
        while (await timer.WaitForNextTickAsync(stoppingToken));
    }

    public async Task<int> DispatchPendingAsync(CancellationToken ct)
    {
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<NotificationsDbContext>();
        var sender = scope.ServiceProvider.GetRequiredService<IEmailSender>();
        var settings = options.Value;
        var now = time.GetUtcNow();

        var sent = 0;
        for (var i = 0; i < Batch; i++)
        {
            // One email per transaction, its row locked until the outcome is saved: another instance skips it
            // instead of sending it too, and a crash mid-send releases it for the next run (at least once).
            await using var claim = await db.Database.BeginTransactionAsync(ct);
            var notification = (await db.Notifications
                .FromSql($"""
                    SELECT * FROM notification
                    WHERE "EmailStatus" = 'Pending' AND "EmailNextAttemptAt" <= {now}
                    ORDER BY "CreatedAt"
                    LIMIT 1
                    FOR UPDATE SKIP LOCKED
                    """)
                .ToListAsync(ct))
                .SingleOrDefault();
            if (notification is null)
            {
                break;
            }

            notification.EmailAttempts++;
            try
            {
                await sender.SendAsync(notification.EmailTo!, Subject(notification), Body(notification, settings), ct);
                notification.EmailStatus = EmailStatus.Sent;
                notification.EmailSentAt = time.GetUtcNow();
                AppMetrics.Emails.WithLabels("sent").Inc();
                notification.EmailLastError = null;
                sent++;
            }
            catch (Exception ex) when (!ct.IsCancellationRequested)
            {
                notification.EmailLastError = ex.Message.Length > 1000 ? ex.Message[..1000] : ex.Message;
                if (notification.EmailAttempts >= settings.MaxAttempts)
                {
                    notification.EmailStatus = EmailStatus.Failed;
                    log.EmailFailed(ex, notification.Id);
                    AppMetrics.Emails.WithLabels("failed").Inc();
                }
                else
                {
                    AppMetrics.Emails.WithLabels("retry").Inc();
                    // 30 s, 1 min, 2 min, 4 min ...
                    notification.EmailNextAttemptAt = time.GetUtcNow()
                        + TimeSpan.FromSeconds(30 * Math.Pow(2, notification.EmailAttempts - 1));
                }
            }

            await db.SaveChangesAsync(ct);
            await claim.CommitAsync(ct);
        }

        return sent;
    }

    internal static string Subject(Notification n) => $"CivicDesk: {n.TitleRo} / {n.TitleEn}";

    /// <summary>Bilingual plain text: Romanian first, English below.</summary>
    internal static string Body(Notification n, EmailOptions settings)
    {
        var link = settings.WebAppUrl.TrimEnd('/') + n.Link;
        return $"""
            {n.TitleRo}

            {n.BodyRo}

            Detalii: {link}

            ----------------------------------------

            {n.TitleEn}

            {n.BodyEn}

            Details: {link}

            --
            CivicDesk – mesaj automat, vă rugăm nu răspundeți. / Automated message, please do not reply.
            """;
    }
}
