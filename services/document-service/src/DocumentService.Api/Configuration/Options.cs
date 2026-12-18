namespace DocumentService.Api.Configuration;

public sealed class StorageOptions
{
    public const string Section = "Storage";

    public string ServiceUrl { get; set; } = "http://localhost:9000";
    public string AccessKey { get; set; } = "";
    public string SecretKey { get; set; } = "";
    public string Bucket { get; set; } = "civicdesk-documents";
}

public sealed class AuthOptions
{
    public const string Section = "Auth";

    public string Authority { get; set; } = "http://localhost:8180/realms/civicdesk";
    public string Audience { get; set; } = "document-service";
    public bool RequireHttpsMetadata { get; set; }

    /// <summary>
    /// Where to read the OpenID metadata and signing keys when Keycloak is reached under another name than
    /// the token issuer (in Kubernetes: http://host.k3d.internal:8180/...). Empty: derived from Authority.
    /// </summary>
    public string MetadataAddress { get; set; } = "";
}

public sealed class CaseServiceOptions
{
    public const string Section = "CaseService";

    public string BaseUrl { get; set; } = "http://localhost:8081";
}

/// <summary>Automatic document pre-check (ADR 0013).</summary>
public sealed class PreCheckOptions
{
    public const string Section = "PreCheck";

    /// <summary>Auto: Claude when an API key is configured, otherwise the local heuristic classifier.</summary>
    public string Classifier { get; set; } = "Auto";
    public string Model { get; set; } = "claude-opus-5-5";
    /// <summary>Folder with Tesseract language data (ron, eng); copied next to the binaries by the build.</summary>
    public string TessdataPath { get; set; } = Path.Combine(AppContext.BaseDirectory, "tessdata");
    /// <summary>Longer texts are cut before classification; the start of a document identifies it.</summary>
    public int MaxClassifierChars { get; set; } = 6000;
    /// <summary>
    /// Key of the HMAC that turns numbers found in documents (CNP, cadastral numbers) into fingerprints,
    /// so they can be compared with the form without being stored.
    /// </summary>
    public string HashKey { get; set; } = "";
}

/// <summary>RabbitMQ: document-service listens for submitted and approved cases (ADR 0011).</summary>
public sealed class RabbitOptions
{
    public const string Section = "Rabbit";

    public string Host { get; set; } = "localhost";
    public int Port { get; set; } = 5672;
    public string User { get; set; } = "";
    public string Password { get; set; } = "";
    public string Exchange { get; set; } = "civicdesk.events";
    /// <summary>Queues are named prefix.case-submitted and prefix.case-approved.</summary>
    public string QueuePrefix { get; set; } = "document-service";
    public string DeadLetterExchange { get; set; } = "document-service.dlx";
    public string DeadLetterQueue { get; set; } = "document-service.dlq";
    public ushort Prefetch { get; set; } = 2;
    public bool Enabled { get; set; } = true;
}

/// <summary>Certificates issued for approved cases (ADR 0014).</summary>
public sealed class CertificateOptions
{
    public const string Section = "Certificates";

    /// <summary>Base URL of the web app; the QR code points to {WebAppUrl}/verify/{code}.</summary>
    public string WebAppUrl { get; set; } = "http://localhost:5180";
    /// <summary>Fictional issuer: a demo must never look like a document of a real authority.</summary>
    public string IssuerName { get; set; } = "Primăria Municipiului Exemplu (demonstrație CivicDesk)";
}

/// <summary>The key that signs certificates (ADR 0030): a base64 PKCS#12 file and its password, from the environment.</summary>
public sealed class CertificateSigningOptions
{
    public const string Section = "CertificateSigning";

    public string? Key { get; set; }
    public string? Password { get; set; }
}
