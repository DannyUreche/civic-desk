using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using NotificationService.Api.Email;
using NotificationService.Api.Events;
using NotificationService.Api.Notifications;
using NotificationService.Api.Privacy;
using NotificationService.Api.Tests.Infrastructure;
using RabbitMQ.Client;

namespace NotificationService.Api.Tests;

/// <summary>End to end through the broker: publish like case-service does, read what the service stored.</summary>
[Collection(NotificationServiceFixtureGroup.Name)]
public sealed class ConsumerTests(NotificationServiceFactory factory)
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    [Fact]
    public async Task PublishedEventBecomesANotificationAndAnEmail()
    {
        _ = factory.Server; // starts the host, hence the consumer
        var e = TestEvents.Case("CASE_SUBMITTED", applicantId: "citizen-consumer", applicantEmail: "consumer@example.com");

        await PublishAsync(OutboxRoutingKey(e.EventType), JsonSerializer.SerializeToUtf8Bytes(e, Json), e.EventId);

        var stored = await WaitForAsync(async db => await db.Notifications.SingleOrDefaultAsync(n => n.EventId == e.EventId));
        Assert.Equal("citizen-consumer", stored.RecipientUserId);
        Assert.Equal(EmailStatus.Pending, stored.EmailStatus);

        await factory.Services.GetRequiredService<EmailDispatcher>().DispatchPendingAsync(CancellationToken.None);

        var email = Assert.Single(factory.Emails.Sent, m => m.To == "consumer@example.com");
        Assert.Contains("CD-2026-000042", email.Subject, StringComparison.Ordinal);
        Assert.Contains($"http://localhost:5180/citizen/cases/{e.CaseId}", email.Body, StringComparison.Ordinal);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<NotificationsDbContext>();
        Assert.Equal(EmailStatus.Sent, (await db.Notifications.SingleAsync(n => n.EventId == e.EventId)).EmailStatus);

        // The counter behind the EmailsFailing alert and the dashboard (ADR 0025), under the name they query.
        using var exported = new MemoryStream();
        await Prometheus.Metrics.DefaultRegistry.CollectAndExportAsTextAsync(exported);
        Assert.Contains("civicdesk_emails_total{outcome=\"sent\"}", System.Text.Encoding.UTF8.GetString(exported.ToArray()), StringComparison.Ordinal);
    }

    [Fact]
    public async Task AccountErasedDeletesTheCitizensNotifications()
    {
        _ = factory.Server;
        var mine = TestEvents.Case("CASE_SUBMITTED", applicantId: "citizen-erased", applicantEmail: "erased@example.com");
        var other = TestEvents.Case("CASE_SUBMITTED", applicantId: "citizen-staying");
        await PublishAsync(OutboxRoutingKey(mine.EventType), JsonSerializer.SerializeToUtf8Bytes(mine, Json), mine.EventId);
        await PublishAsync(OutboxRoutingKey(other.EventType), JsonSerializer.SerializeToUtf8Bytes(other, Json), other.EventId);
        await WaitForAsync(async db => await db.Notifications.SingleOrDefaultAsync(n => n.EventId == other.EventId));

        using var citizen = factory.ClientFor("citizen-erased", ["CITIZEN"]);
        var before = await citizen.GetFromJsonAsync<NotificationExport>(new Uri("/api/me/export", UriKind.Relative));
        Assert.Equal("erased@example.com", Assert.Single(before!.Notifications).EmailTo);

        var erased = new AccountErasedMessage(Guid.NewGuid(), "ACCOUNT_ERASED", "citizen-erased");
        await PublishAsync("account.erased", JsonSerializer.SerializeToUtf8Bytes(erased, Json), erased.EventId);

        await WaitForAsync(async db =>
            await db.Notifications.AnyAsync(n => n.RecipientUserId == "citizen-erased") ? null : "gone");
        var after = await citizen.GetFromJsonAsync<NotificationExport>(new Uri("/api/me/export", UriKind.Relative));
        Assert.Empty(after!.Notifications);
        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<NotificationsDbContext>();
        Assert.True(await db.Notifications.AnyAsync(n => n.EventId == other.EventId));
    }

    [Fact]
    public async Task RedeliveredEventIsStoredOnce()
    {
        _ = factory.Server;
        var e = TestEvents.Case("CASE_APPROVED", applicantId: "citizen-duplicate");
        var body = JsonSerializer.SerializeToUtf8Bytes(e, Json);

        await PublishAsync(OutboxRoutingKey(e.EventType), body, e.EventId);
        await PublishAsync(OutboxRoutingKey(e.EventType), body, e.EventId);
        // A later event proves both copies of the first one were consumed already (one queue, in order).
        var marker = TestEvents.Case("CASE_REJECTED", applicantId: "citizen-duplicate");
        await PublishAsync(OutboxRoutingKey(marker.EventType), JsonSerializer.SerializeToUtf8Bytes(marker, Json), marker.EventId);
        await WaitForAsync(async db => await db.Notifications.SingleOrDefaultAsync(n => n.EventId == marker.EventId));

        await using var scope = factory.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<NotificationsDbContext>();
        Assert.Equal(1, await db.Notifications.CountAsync(n => n.EventId == e.EventId));
    }

    [Fact]
    public async Task UnreadableMessageIsDeadLettered()
    {
        _ = factory.Server;
        var id = Guid.NewGuid();

        await PublishAsync("case.submitted", "not json"u8.ToArray(), id);

        await using var connection = await factory.ConnectToBrokerAsync();
        await using var channel = await connection.CreateChannelAsync();
        var deadline = DateTime.UtcNow.AddSeconds(20);
        while (DateTime.UtcNow < deadline)
        {
            var message = await channel.BasicGetAsync(NotificationServiceFactory.DeadLetterQueue, autoAck: true);
            if (message?.BasicProperties.MessageId == id.ToString())
            {
                return;
            }

            await Task.Delay(200);
        }

        Assert.Fail("The message did not reach the dead-letter queue");
    }

    private static string OutboxRoutingKey(string eventType) => "case." + eventType["CASE_".Length..].ToLowerInvariant();

    private async Task PublishAsync(string routingKey, byte[] body, Guid messageId)
    {
        await using var connection = await factory.ConnectToBrokerAsync();
        await using var channel = await connection.CreateChannelAsync();
        // The consumer declares the topology on start; wait until its queue exists so nothing is dropped.
        await WaitForQueueAsync(connection);
        var properties = new BasicProperties
        {
            MessageId = messageId.ToString(),
            ContentType = "application/json",
            Persistent = true,
        };
        await channel.BasicPublishAsync(NotificationServiceFactory.Exchange, routingKey, mandatory: false, properties, body);
    }

    private static async Task WaitForQueueAsync(IConnection connection)
    {
        var deadline = DateTime.UtcNow.AddSeconds(20);
        while (true)
        {
            try
            {
                await using var probe = await connection.CreateChannelAsync();
                await probe.QueueDeclarePassiveAsync("notification-service.case-events");
                return;
            }
            catch (RabbitMQ.Client.Exceptions.OperationInterruptedException) when (DateTime.UtcNow < deadline)
            {
                await Task.Delay(200);
            }
        }
    }

    private async Task<T> WaitForAsync<T>(Func<NotificationsDbContext, Task<T?>> query) where T : class
    {
        var deadline = DateTime.UtcNow.AddSeconds(20);
        while (DateTime.UtcNow < deadline)
        {
            await using var scope = factory.Services.CreateAsyncScope();
            if (await query(scope.ServiceProvider.GetRequiredService<NotificationsDbContext>()) is { } found)
            {
                return found;
            }

            await Task.Delay(200);
        }

        throw new TimeoutException("The event was not processed in time");
    }
}
