using System.Collections.Concurrent;
using NotificationService.Api.Email;

namespace NotificationService.Api.Tests.Infrastructure;

public sealed record SentEmail(string To, string Subject, string Body);

/// <summary>Records emails instead of talking SMTP; can be told to fail for one recipient.</summary>
public sealed class FakeEmailSender : IEmailSender
{
    public ConcurrentQueue<SentEmail> Sent { get; } = new();

    public string? FailFor { get; set; }

    public Task SendAsync(string recipient, string subject, string body, CancellationToken ct)
    {
        if (recipient == FailFor)
        {
            throw new InvalidOperationException("SMTP down");
        }

        Sent.Enqueue(new SentEmail(recipient, subject, body));
        return Task.CompletedTask;
    }
}
