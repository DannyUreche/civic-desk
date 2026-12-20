using System.Collections.Concurrent;
using NotificationService.Api.Email;

namespace NotificationService.Api.Tests.Infrastructure;

public sealed record SentEmail(string To, string Subject, string Body);

/// <summary>Records emails instead of talking SMTP; can be told to fail for one recipient.</summary>
public sealed class FakeEmailSender : IEmailSender
{
    public ConcurrentQueue<SentEmail> Sent { get; } = new();

    public string? FailFor { get; set; }

    /// <summary>How long a send takes, so that two dispatchers can overlap.</summary>
    public TimeSpan Delay { get; set; }

    public async Task SendAsync(string recipient, string subject, string body, CancellationToken ct)
    {
        if (recipient == FailFor)
        {
            throw new InvalidOperationException("SMTP down");
        }

        if (Delay > TimeSpan.Zero)
        {
            await Task.Delay(Delay, ct);
        }

        Sent.Enqueue(new SentEmail(recipient, subject, body));
    }
}
