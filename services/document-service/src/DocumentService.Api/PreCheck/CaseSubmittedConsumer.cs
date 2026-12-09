using System.Text.Json;
using DocumentService.Api.Configuration;
using Microsoft.Extensions.Options;
using RabbitMQ.Client;
using RabbitMQ.Client.Events;

namespace DocumentService.Api.PreCheck;

/// <summary>
/// Starts the pre-check when case-service publishes case.submitted (ADR 0011, ADR 0013). Own durable queue,
/// manual acks, failures dead-lettered; reconnects when RabbitMQ is down.
/// </summary>
public sealed class CaseSubmittedConsumer(
    IOptions<RabbitOptions> options, IServiceScopeFactory scopes, ILogger<CaseSubmittedConsumer> log) : BackgroundService
{
    public const string RoutingKey = "case.submitted";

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
            catch (Exception ex) when (ex is not OperationCanceledException)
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
            ClientProvidedName = "document-service",
        };
        await using var connection = await factory.CreateConnectionAsync(ct);
        await using var channel = await connection.CreateChannelAsync(cancellationToken: ct);

        await channel.ExchangeDeclareAsync(settings.Exchange, ExchangeType.Topic, durable: true, cancellationToken: ct);
        await channel.ExchangeDeclareAsync(settings.DeadLetterExchange, ExchangeType.Fanout, durable: true, cancellationToken: ct);
        await channel.QueueDeclareAsync(settings.DeadLetterQueue, durable: true, exclusive: false, autoDelete: false,
            cancellationToken: ct);
        await channel.QueueBindAsync(settings.DeadLetterQueue, settings.DeadLetterExchange, "", cancellationToken: ct);
        await channel.QueueDeclareAsync(settings.Queue, durable: true, exclusive: false, autoDelete: false,
            arguments: new Dictionary<string, object?> { ["x-dead-letter-exchange"] = settings.DeadLetterExchange },
            cancellationToken: ct);
        await channel.QueueBindAsync(settings.Queue, settings.Exchange, RoutingKey, cancellationToken: ct);
        // OCR is CPU-heavy: a small prefetch keeps the work spread over instances.
        await channel.BasicQosAsync(0, settings.Prefetch, false, ct);

        var consumer = new AsyncEventingBasicConsumer(channel);
        consumer.ReceivedAsync += async (_, delivery) => await OnMessageAsync(channel, delivery, ct);
        await channel.BasicConsumeAsync(settings.Queue, autoAck: false, consumer, ct);
        log.Consuming(settings.Queue);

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
        try
        {
            var message = JsonSerializer.Deserialize<CaseSubmitted>(delivery.Body.Span, Json)
                ?? throw new JsonException("Empty message");
            await using var scope = scopes.CreateAsyncScope();
            await scope.ServiceProvider.GetRequiredService<DocumentAnalyzer>()
                .AnalyzeCaseAsync(message.CaseId, message.Applicant?.Name, ct);
            await channel.BasicAckAsync(delivery.DeliveryTag, multiple: false, ct);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            log.MessageDeadLettered(ex, delivery.BasicProperties.MessageId);
            await channel.BasicNackAsync(delivery.DeliveryTag, multiple: false, requeue: false, ct);
        }
    }

    /// <summary>The fields of case-service's event payload that the pre-check needs.</summary>
    private sealed record CaseSubmitted(Guid CaseId, Applicant? Applicant);

    private sealed record Applicant(string? Name);
}
