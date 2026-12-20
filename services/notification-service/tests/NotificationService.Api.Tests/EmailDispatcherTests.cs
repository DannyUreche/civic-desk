using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using NotificationService.Api.Email;
using NotificationService.Api.Events;
using NotificationService.Api.Notifications;
using NotificationService.Api.Tests.Infrastructure;

namespace NotificationService.Api.Tests;

[Collection(NotificationServiceFixtureGroup.Name)]
public sealed class EmailDispatcherTests(NotificationServiceFactory factory)
{
    [Fact]
    public async Task FailedEmailIsRetriedLaterThenGivenUp()
    {
        const string address = "broken@example.com";
        factory.Emails.FailFor = address;
        var notification = NotificationComposer.Compose(
            TestEvents.Case("CASE_APPROVED", applicantEmail: address), DateTimeOffset.UtcNow.AddMinutes(-1)).Single();
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<NotificationsDbContext>();
            db.Notifications.Add(notification);
            await db.SaveChangesAsync();
        }

        var dispatcher = factory.Services.GetRequiredService<EmailDispatcher>();
        await dispatcher.DispatchPendingAsync(CancellationToken.None);

        var afterFirst = await LoadAsync(notification.Id);
        Assert.Equal(EmailStatus.Pending, afterFirst.EmailStatus);
        Assert.Equal(1, afterFirst.EmailAttempts);
        Assert.Equal("SMTP down", afterFirst.EmailLastError);
        Assert.True(afterFirst.EmailNextAttemptAt > DateTimeOffset.UtcNow, "the retry waits (backoff)");

        // Not due yet: another run leaves it alone.
        await dispatcher.DispatchPendingAsync(CancellationToken.None);
        Assert.Equal(1, (await LoadAsync(notification.Id)).EmailAttempts);

        // Make every retry due at once until the attempts run out.
        for (var i = 0; i < 4; i++)
        {
            await using (var scope = factory.Services.CreateAsyncScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<NotificationsDbContext>();
                await db.Notifications.Where(n => n.Id == notification.Id)
                    .ExecuteUpdateAsync(s => s.SetProperty(n => n.EmailNextAttemptAt, DateTimeOffset.UtcNow.AddSeconds(-1)));
            }

            await dispatcher.DispatchPendingAsync(CancellationToken.None);
        }

        var last = await LoadAsync(notification.Id);
        Assert.Equal(EmailStatus.Failed, last.EmailStatus);
        Assert.Equal(5, last.EmailAttempts);
        Assert.DoesNotContain(factory.Emails.Sent, m => m.To == address);
    }

    [Fact]
    public async Task TwoDispatchersRunningAtOnceSendEachEmailOnce()
    {
        // A second replica, or the old pod still running during a rolling update.
        var addresses = Enumerable.Range(0, 5).Select(i => $"once-{i}@example.com").ToList();
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<NotificationsDbContext>();
            foreach (var address in addresses)
            {
                // A day old, so these come first however many emails other tests of the collection left pending.
                db.Notifications.AddRange(NotificationComposer.Compose(
                    TestEvents.Case("CASE_APPROVED", applicantEmail: address), DateTimeOffset.UtcNow.AddDays(-1)));
            }

            await db.SaveChangesAsync();
        }

        factory.Emails.Delay = TimeSpan.FromMilliseconds(200);
        try
        {
            var dispatcher = factory.Services.GetRequiredService<EmailDispatcher>();
            await Task.WhenAll(
                dispatcher.DispatchPendingAsync(CancellationToken.None),
                dispatcher.DispatchPendingAsync(CancellationToken.None));
        }
        finally
        {
            factory.Emails.Delay = TimeSpan.Zero;
        }

        Assert.All(addresses, address => Assert.Single(factory.Emails.Sent, m => m.To == address));
    }

    private async Task<Notification> LoadAsync(Guid id)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        return await scope.ServiceProvider.GetRequiredService<NotificationsDbContext>()
            .Notifications.AsNoTracking().SingleAsync(n => n.Id == id);
    }
}
