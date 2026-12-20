using System.Text.Json;
using DocumentService.Api.Certificates;
using DocumentService.Api.Configuration;
using DocumentService.Api.PreCheck;
using Microsoft.Extensions.Options;
using RabbitMQ.Client;
using RabbitMQ.Client.Events;

namespace DocumentService.Api.Messaging;

/// <summary>Fields of case-service's event payload (ADR 0011) that document-service uses.</summary>
public sealed record CaseEventPayload(
    Guid EventId,
    string EventType,
    Guid CaseId,
    string? RegistrationNumber,
    string? RequestTypeCode,
    LocalizedName? RequestTypeName,
    string? Department,
    PayloadApplicant? Applicant,
    DateTimeOffset OccurredAt,
    // Only in account.* events (ADR 0023), which carry no case.
    string? UserId = null);

public sealed record LocalizedName(string Ro, string En);

public sealed record PayloadApplicant(string Id, string? Name);

/// <summary>
/// One durable queue bound to one routing key on civicdesk.events, manual acks, failures retried and then
/// dead-lettered (<see cref="Retry"/>), reconnects when RabbitMQ is down. Each subclass handles one kind of case event.
/// </summary>
public abstract class CaseEventConsumer(
    IOptions<RabbitOptions> options, IServiceScopeFactory scopes, ILogger log) : BackgroundService
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    protected abstract string RoutingKey { get; }

    protected abstract string QueueSuffix { get; }

    protected abstract Task HandleAsync(CaseEventPayload payload, IServiceProvider services, CancellationToken ct);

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
        var queue = $"{settings.QueuePrefix}.{QueueSuffix}";
        var factory = new ConnectionFactory
        {
            HostName = settings.Host,
            Port = settings.Port,
            UserName = settings.User,
            Password = settings.Password,
            ClientProvidedName = $"document-service ({QueueSuffix})",
        };
        await using var connection = await factory.CreateConnectionAsync(ct);
        await using var channel = await connection.CreateChannelAsync(cancellationToken: ct);

        await channel.ExchangeDeclareAsync(settings.Exchange, ExchangeType.Topic, durable: true, cancellationToken: ct);
        await channel.ExchangeDeclareAsync(settings.DeadLetterExchange, ExchangeType.Fanout, durable: true, cancellationToken: ct);
        await channel.QueueDeclareAsync(settings.DeadLetterQueue, durable: true, exclusive: false, autoDelete: false,
            cancellationToken: ct);
        await channel.QueueBindAsync(settings.DeadLetterQueue, settings.DeadLetterExchange, "", cancellationToken: ct);
        await channel.QueueDeclareAsync(queue, durable: true, exclusive: false, autoDelete: false,
            arguments: new Dictionary<string, object?> { ["x-dead-letter-exchange"] = settings.DeadLetterExchange },
            cancellationToken: ct);
        await channel.QueueBindAsync(queue, settings.Exchange, RoutingKey, cancellationToken: ct);
        // OCR and PDF generation are CPU-heavy: a small prefetch spreads the work over instances.
        await channel.BasicQosAsync(0, settings.Prefetch, false, ct);

        var consumer = new AsyncEventingBasicConsumer(channel);
        consumer.ReceivedAsync += async (_, delivery) => await OnMessageAsync(channel, delivery, ct);
        await channel.BasicConsumeAsync(queue, autoAck: false, consumer, ct);
        log.Consuming(queue);

        var closed = new TaskCompletionSource();
        connection.ConnectionShutdownAsync += (_, _) =>
        {
            closed.TrySetResult();
            return Task.CompletedTask;
        };
        await closed.Task.WaitAsync(ct);
        throw new InvalidOperationException("RabbitMQ connection closed");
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
        CaseEventPayload payload;
        try
        {
            payload = JsonSerializer.Deserialize<CaseEventPayload>(delivery.Body.Span, Json)
                ?? throw new JsonException("Empty message");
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
                await HandleAsync(payload, scope.ServiceProvider, token);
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

/// <summary>case.submitted starts the document pre-check (ADR 0013).</summary>
public sealed class CaseSubmittedConsumer(
    IOptions<RabbitOptions> options, IServiceScopeFactory scopes, ILogger<CaseSubmittedConsumer> log)
    : CaseEventConsumer(options, scopes, log)
{
    protected override string RoutingKey => "case.submitted";

    protected override string QueueSuffix => "case-submitted";

    protected override async Task HandleAsync(CaseEventPayload payload, IServiceProvider services, CancellationToken ct) =>
        await services.GetRequiredService<DocumentAnalyzer>().AnalyzeCaseAsync(payload.CaseId, payload.Applicant?.Name, ct);
}

/// <summary>case.approved issues the certificate (ADR 0014).</summary>
public sealed class CaseApprovedConsumer(
    IOptions<RabbitOptions> options, IServiceScopeFactory scopes, ILogger<CaseApprovedConsumer> log)
    : CaseEventConsumer(options, scopes, log)
{
    protected override string RoutingKey => "case.approved";

    protected override string QueueSuffix => "case-approved";

    protected override async Task HandleAsync(CaseEventPayload payload, IServiceProvider services, CancellationToken ct) =>
        await services.GetRequiredService<CertificateIssuer>().IssueAsync(payload, ct);
}
