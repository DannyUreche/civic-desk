using Amazon.Runtime;
using Amazon.S3;
using DocumentService.Api.Cases;
using DocumentService.Api.PreCheck;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Testcontainers.Minio;
using Testcontainers.PostgreSql;

namespace DocumentService.Api.Tests.Infrastructure;

/// <summary>
/// Runs the real application against throw-away PostgreSQL and MinIO containers.
/// Keycloak and case-service are replaced: a test authentication scheme and a fake client.
/// </summary>
public sealed class DocumentServiceFactory : WebApplicationFactory<Program>, IAsyncLifetime
{
    public const string Bucket = "civicdesk-documents";

    private readonly PostgreSqlContainer _postgres = new PostgreSqlBuilder("postgres:17-alpine")
        .WithDatabase("document_db")
        .Build();

    // Upstream MinIO images are no longer published; same community image as docker-compose.yml.
    private readonly MinioContainer _minio = new MinioBuilder("pgsty/minio:RELEASE.2026-08-04T00-00-00Z")
        .Build();

    public FakeCaseServiceClient Cases { get; } = new();

    public FakeOcrEngine Ocr { get; } = new();

    public const string HashKey = "test-precheck-hash-key";

    public async Task InitializeAsync()
    {
        await Task.WhenAll(_postgres.StartAsync(), _minio.StartAsync());
        using var s3 = CreateS3Client();
        await s3.PutBucketAsync(Bucket);
    }

    public new async Task DisposeAsync()
    {
        await _postgres.DisposeAsync();
        await _minio.DisposeAsync();
        await base.DisposeAsync();
    }

    public AmazonS3Client CreateS3Client() => new(
        new BasicAWSCredentials(_minio.GetAccessKey(), _minio.GetSecretKey()),
        new AmazonS3Config { ServiceURL = _minio.GetConnectionString(), ForcePathStyle = true, AuthenticationRegion = "us-east-1" });

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment("Testing");
        builder.UseSetting("ConnectionStrings:Documents", _postgres.GetConnectionString());
        builder.UseSetting("Storage:ServiceUrl", _minio.GetConnectionString());
        builder.UseSetting("Storage:AccessKey", _minio.GetAccessKey());
        builder.UseSetting("Storage:SecretKey", _minio.GetSecretKey());
        builder.UseSetting("Storage:Bucket", Bucket);
        // No broker in these tests: the analyzer is called directly. No network AI: local rules.
        builder.UseSetting("Rabbit:Enabled", "false");
        builder.UseSetting("METRICS_PORT", "0");
        builder.UseSetting("PreCheck:Classifier", "Heuristic");
        builder.UseSetting("PreCheck:HashKey", HashKey);

        builder.ConfigureTestServices(services =>
        {
            services.AddAuthentication(TestAuthHandler.SchemeName)
                .AddScheme<AuthenticationSchemeOptions, TestAuthHandler>(TestAuthHandler.SchemeName, _ => { });
            services.PostConfigure<AuthenticationOptions>(o =>
            {
                o.DefaultAuthenticateScheme = TestAuthHandler.SchemeName;
                o.DefaultChallengeScheme = TestAuthHandler.SchemeName;
            });
            services.RemoveAll<ICaseServiceClient>();
            services.AddSingleton<ICaseServiceClient>(Cases);
            services.RemoveAll<IOcrEngine>();
            services.AddSingleton<IOcrEngine>(Ocr);
        });
    }

    /// <summary>An HTTP client authenticated as the given user.</summary>
    public HttpClient ClientFor(string userId, params string[] roles)
    {
        var client = CreateClient();
        client.DefaultRequestHeaders.Add(TestAuthHandler.UserHeader, userId);
        client.DefaultRequestHeaders.Add(TestAuthHandler.RolesHeader, string.Join(',', roles));
        return client;
    }
}

[CollectionDefinition(Name)]
public sealed class DocumentServiceFixtureGroup : ICollectionFixture<DocumentServiceFactory>
{
    public const string Name = "document-service";
}
