using System.Text.Json;
using Microsoft.Extensions.Options;
using NotificationService.Api.Configuration;
using NotificationService.Api.Privacy;
using RabbitMQ.Client;
using RabbitMQ.Client.Events;

namespace NotificationService.Api.Events;

/// <summary>
/// Consumes case events (ADR 0012) and account.erased (ADR 0023): own durable queue bound to case.# and
/// account.erased on civicdesk.events, manual acks. A failure is retried a few times (<see cref="Retry"/>), then
/// dead-lettered (no requeue, so a poison message cannot loop). Reconnects if RabbitMQ is down.
/// </summary>
public sealed class RabbitConsumer(
    IOptions<RabbitOptions> options, IServiceScopeFactory scopes, ILogger<RabbitConsumer> log) : BackgroundService
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var settings = options.Value;
        if (!settings.Enabled)
        {
            return;
        }

        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await ConsumeAsync(settings, stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                return;
            }
            catch (Exception ex) when (!stoppingToken.IsCancellationRequested)
            {
                log.BrokerUnavailable(ex);
                await Task.Delay(TimeSpan.FromSeconds(5), stoppingToken);
            }
        }
    }

    private async Task ConsumeAsync(RabbitOptions settings, CancellationToken ct)
    {
        var factory = new ConnectionFactory
        {
            HostName = settings.Host,
            Port = settings.Port,
            UserName = settings.User,
            Password = settings.Password,
            ClientProvidedName = "notification-service",
        };
        await using var connection = await factory.CreateConnectionAsync(ct);
        await using var channel = await connection.CreateChannelAsync(cancellationToken: ct);

        await DeclareTopologyAsync(channel, settings, ct);
        await channel.BasicQosAsync(0, settings.Prefetch, false, ct);

        var consumer = new AsyncEventingBasicConsumer(channel);
        consumer.ReceivedAsync += async (_, delivery) => await OnMessageAsync(channel, delivery, ct);
        await channel.BasicConsumeAsync(settings.Queue, autoAck: false, consumer, ct);
        log.Consuming(settings.Queue);

        // Stay here until shutdown or until the connection drops (then the outer loop reconnects).
        var closed = new TaskCompletionSource();
        connection.ConnectionShutdownAsync += (_, _) =>
        {
            closed.TrySetResult();
            return Task.CompletedTask;
        };
        await closed.Task.WaitAsync(ct);
        throw new InvalidOperationException("RabbitMQ connection closed");
    }

    public static async Task DeclareTopologyAsync(IChannel channel, RabbitOptions settings, CancellationToken ct)
    {
        await channel.ExchangeDeclareAsync(settings.Exchange, ExchangeType.Topic, durable: true, cancellationToken: ct);
        await channel.ExchangeDeclareAsync(settings.DeadLetterExchange, ExchangeType.Fanout, durable: true, cancellationToken: ct);
        await channel.QueueDeclareAsync(settings.DeadLetterQueue, durable: true, exclusive: false, autoDelete: false,
            cancellationToken: ct);
        await channel.QueueBindAsync(settings.DeadLetterQueue, settings.DeadLetterExchange, "", cancellationToken: ct);
        await channel.QueueDeclareAsync(settings.Queue, durable: true, exclusive: false, autoDelete: false,
            arguments: new Dictionary<string, object?> { ["x-dead-letter-exchange"] = settings.DeadLetterExchange },
            cancellationToken: ct);
        await channel.QueueBindAsync(settings.Queue, settings.Exchange, "case.#", cancellationToken: ct);
        await channel.QueueBindAsync(settings.Queue, settings.Exchange, "account.erased", cancellationToken: ct);
    }

    private async Task OnMessageAsync(IChannel channel, BasicDeliverEventArgs delivery, CancellationToken ct)
    {
        if (await HandleWithRetriesAsync(delivery, ct))
        {
            await channel.BasicAckAsync(delivery.DeliveryTag, multiple: false, ct);
        }
        else
        {
            await channel.BasicNackAsync(delivery.DeliveryTag, multiple: false, requeue: false, ct);
        }
    }

    /// <summary>True once handled; false (dead-lettered) when the message is unreadable or still fails after the retries.</summary>
    private async Task<bool> HandleWithRetriesAsync(BasicDeliverEventArgs delivery, CancellationToken ct)
    {
        var messageId = delivery.BasicProperties.MessageId;
        Func<IServiceProvider, CancellationToken, Task> handle;
        try
        {
            if (delivery.RoutingKey == "account.erased")
            {
                var erased = JsonSerializer.Deserialize<AccountErasedMessage>(delivery.Body.Span, Json)
                    ?? throw new JsonException("Empty message");
                handle = (services, token) => services.GetRequiredService<AccountEraser>().EraseAsync(erased.UserId, token);
            }
            else
            {
                var message = JsonSerializer.Deserialize<CaseEventMessage>(delivery.Body.Span, Json)
                    ?? throw new JsonException("Empty message");
                handle = (services, token) => services.GetRequiredService<CaseEventProcessor>().HandleAsync(message, token);
            }
        }
        catch (Exception ex) when (!ct.IsCancellationRequested)
        {
            // An unreadable message never gets better: no retries. (Not only JsonException: whatever the
            // deserializer throws, the message must be settled, or it would hold a prefetch slot.)
            log.MessageDeadLettered(ex, messageId);
            return false;
        }

        return await Retry.RunAsync(
            async token =>
            {
                await using var scope = scopes.CreateAsyncScope();
                await handle(scope.ServiceProvider, token);
            },
            Retry.Delays,
            (ex, attempt) =>
            {
                if (attempt > Retry.Delays.Count)
                {
                    log.MessageDeadLettered(ex, messageId);
                }
                else
                {
                    log.MessageRetrying(ex, messageId, attempt);
                }
            },
            ct);
    }
}
