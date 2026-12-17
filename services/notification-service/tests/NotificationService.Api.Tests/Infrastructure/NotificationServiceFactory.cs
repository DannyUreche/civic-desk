using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using NotificationService.Api.Email;
using RabbitMQ.Client;
using Testcontainers.PostgreSql;
using Testcontainers.RabbitMq;

namespace NotificationService.Api.Tests.Infrastructure;

/// <summary>
/// Runs the real application, consumer included, against throw-away PostgreSQL and RabbitMQ containers.
/// Keycloak and SMTP are replaced: a test authentication scheme and an in-memory email sender.
/// </summary>
public sealed class NotificationServiceFactory : WebApplicationFactory<Program>, IAsyncLifetime
{
    public const string Exchange = "civicdesk.events";
    public const string DeadLetterQueue = "notification-service.case-events.dlq";

    private readonly PostgreSqlContainer _postgres = new PostgreSqlBuilder("postgres:17-alpine")
        .WithDatabase("notification_db")
        .Build();

    private readonly RabbitMqContainer _rabbit = new RabbitMqBuilder("rabbitmq:4.1-alpine")
        .WithUsername("test")
        .WithPassword("test")
        .Build();

    public FakeEmailSender Emails { get; } = new();

    public async Task InitializeAsync()
    {
        await Task.WhenAll(_postgres.StartAsync(), _rabbit.StartAsync());
    }

    public new async Task DisposeAsync()
    {
        await base.DisposeAsync();
        await _postgres.DisposeAsync();
        await _rabbit.DisposeAsync();
    }

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment("Testing");
        builder.UseSetting("ConnectionStrings:Notifications", _postgres.GetConnectionString());
        builder.UseSetting("Rabbit:Host", _rabbit.Hostname);
        builder.UseSetting("METRICS_PORT", "0");
        builder.UseSetting("Rabbit:Port", _rabbit.GetMappedPublicPort(5672).ToString(System.Globalization.CultureInfo.InvariantCulture));
        builder.UseSetting("Rabbit:User", "test");
        builder.UseSetting("Rabbit:Password", "test");
        // Tests run the dispatcher by hand; the background one only does its first, empty run.
        builder.UseSetting("Email:DispatchInterval", "01:00:00");

        builder.ConfigureTestServices(services =>
        {
            services.AddAuthentication(TestAuthHandler.SchemeName)
                .AddScheme<AuthenticationSchemeOptions, TestAuthHandler>(TestAuthHandler.SchemeName, _ => { });
            services.PostConfigure<AuthenticationOptions>(o =>
            {
                o.DefaultAuthenticateScheme = TestAuthHandler.SchemeName;
                o.DefaultChallengeScheme = TestAuthHandler.SchemeName;
            });
            services.RemoveAll<IEmailSender>();
            services.AddSingleton<IEmailSender>(Emails);
        });
    }

    public async Task<IConnection> ConnectToBrokerAsync() =>
        await new ConnectionFactory { Uri = new Uri(_rabbit.GetConnectionString()) }.CreateConnectionAsync();

    /// <summary>An HTTP client authenticated as the given user.</summary>
    public HttpClient ClientFor(string userId, string[] roles, params string[] departments)
    {
        var client = CreateClient();
        client.DefaultRequestHeaders.Add(TestAuthHandler.UserHeader, userId);
        client.DefaultRequestHeaders.Add(TestAuthHandler.RolesHeader, string.Join(',', roles));
        client.DefaultRequestHeaders.Add(TestAuthHandler.DepartmentsHeader, string.Join(',', departments));
        return client;
    }
}

[CollectionDefinition(Name)]
public sealed class NotificationServiceFixtureGroup : ICollectionFixture<NotificationServiceFactory>
{
    public const string Name = "notification-service";
}
