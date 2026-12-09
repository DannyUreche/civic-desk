namespace NotificationService.Api.Configuration;

public sealed class AuthOptions
{
    public const string Section = "Auth";

    public string Authority { get; set; } = "http://localhost:8180/realms/civicdesk";
    public string Audience { get; set; } = "notification-service";
    public bool RequireHttpsMetadata { get; set; }

    /// <summary>
    /// Where to read the OpenID metadata and signing keys when Keycloak is reached under another name than
    /// the token issuer (in Kubernetes: http://host.k3d.internal:8180/...). Empty: derived from Authority.
    /// </summary>
    public string MetadataAddress { get; set; } = "";
}

/// <summary>RabbitMQ connection and topology (ADR 0011, ADR 0012).</summary>
public sealed class RabbitOptions
{
    public const string Section = "Rabbit";

    public string Host { get; set; } = "localhost";
    public int Port { get; set; } = 5672;
    public string User { get; set; } = "";
    public string Password { get; set; } = "";
    public string Exchange { get; set; } = "civicdesk.events";
    public string Queue { get; set; } = "notification-service.case-events";
    public string DeadLetterExchange { get; set; } = "notification-service.dlx";
    public string DeadLetterQueue { get; set; } = "notification-service.case-events.dlq";
    public ushort Prefetch { get; set; } = 10;
    public bool Enabled { get; set; } = true;
}

public sealed class EmailOptions
{
    public const string Section = "Email";

    public string SmtpHost { get; set; } = "localhost";
    public int SmtpPort { get; set; } = 1025;
    public bool UseSsl { get; set; }
    public string FromAddress { get; set; } = "no-reply@civicdesk.local";
    public string FromName { get; set; } = "CivicDesk";
    public TimeSpan DispatchInterval { get; set; } = TimeSpan.FromSeconds(5);
    public int MaxAttempts { get; set; } = 5;
    /// <summary>Base URL of the web app, used for links in emails.</summary>
    public string WebAppUrl { get; set; } = "http://localhost:5180";
}
