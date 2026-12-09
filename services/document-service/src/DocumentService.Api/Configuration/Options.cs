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
}

public sealed class CaseServiceOptions
{
    public const string Section = "CaseService";

    public string BaseUrl { get; set; } = "http://localhost:8081";
}
