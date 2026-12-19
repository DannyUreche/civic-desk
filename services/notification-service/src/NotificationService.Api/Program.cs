// CivicDesk notification-service: consumes case events from RabbitMQ (ADR 0011/0012), stores in-app
// notifications and sends emails.

using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authorization;
using Microsoft.EntityFrameworkCore;
using NotificationService.Api.Auth;
using NotificationService.Api.Configuration;
using NotificationService.Api.Email;
using NotificationService.Api.Events;
using NotificationService.Api.Live;
using NotificationService.Api.Notifications;
using NotificationService.Api.Observability;
using NotificationService.Api.Privacy;

// Local development: secrets come from the repository's git-ignored .env file.
if (Environment.GetEnvironmentVariable("ASPNETCORE_ENVIRONMENT") == "Development")
{
    DotEnv.LoadFromRepositoryRoot();
}

var builder = WebApplication.CreateBuilder(args);
builder.AddCivicDeskTracing();
builder.AddCivicDeskMetrics();

builder.Services.Configure<AuthOptions>(builder.Configuration.GetSection(AuthOptions.Section));
builder.Services.Configure<EmailOptions>(builder.Configuration.GetSection(EmailOptions.Section));
builder.Services.Configure<RabbitOptions>(builder.Configuration.GetSection(RabbitOptions.Section));
builder.Services.PostConfigure<RabbitOptions>(rabbit =>
{
    // Locally the broker user from .env (same one docker-compose creates).
    if (string.IsNullOrEmpty(rabbit.User))
    {
        rabbit.User = builder.Configuration["RABBITMQ_USER"] ?? "guest";
    }

    if (string.IsNullOrEmpty(rabbit.Password))
    {
        rabbit.Password = builder.Configuration["RABBITMQ_PASSWORD"] ?? "guest";
    }
});

// --- Database ---
var connectionString = builder.Configuration.GetConnectionString("Notifications")
    ?? $"Host=localhost;Port={builder.Configuration["POSTGRES_HOST_PORT"] ?? "5442"};Database=notification_db;"
       + $"Username=notification_user;Password={builder.Configuration["NOTIFICATION_DB_PASSWORD"]}";
builder.Services.AddDbContext<NotificationsDbContext>(options => options.UseNpgsql(connectionString));

// --- Messaging and email ---
builder.Services.AddScoped<CaseEventProcessor>();
builder.Services.AddSingleton<LiveFeed>();
builder.Services.AddScoped<AccountEraser>();
builder.Services.AddHostedService<RabbitConsumer>();
builder.Services.AddScoped<IEmailSender, SmtpEmailSender>();
builder.Services.AddSingleton<EmailDispatcher>();
builder.Services.AddHostedService(sp => sp.GetRequiredService<EmailDispatcher>());

// --- Security: Keycloak JWTs, same realm as the other services ---
var auth = builder.Configuration.GetSection(AuthOptions.Section).Get<AuthOptions>() ?? new AuthOptions();
builder.Services
    .AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(options =>
    {
        options.Authority = auth.Authority;
        options.Audience = auth.Audience;
        options.RequireHttpsMetadata = auth.RequireHttpsMetadata;
        if (!string.IsNullOrEmpty(auth.MetadataAddress))
        {
            // The issuer stays Authority (what the browser sees); only the keys are fetched elsewhere.
            options.MetadataAddress = auth.MetadataAddress;
        }

        options.MapInboundClaims = false; // keep Keycloak claim names (sub, realm_access, departments)
        // As case-service (Spring's default): a token stops working a minute after it expires, not five
        // (JwtBearer's default), so a disabled account loses access sooner.
        options.TokenValidationParameters.ClockSkew = TimeSpan.FromMinutes(1);
        options.Events = new JwtBearerEvents
        {
            OnTokenValidated = context =>
            {
                KeycloakClaims.AddRoleClaims(context.Principal!);
                return Task.CompletedTask;
            },
        };
    });
// Deny by default: an endpoint without its own rule needs a signed-in user; public ones say AllowAnonymous.
builder.Services.AddAuthorizationBuilder()
    .SetFallbackPolicy(new AuthorizationPolicyBuilder().RequireAuthenticatedUser().Build());

builder.Services.AddProblemDetails();
builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddCors(options => options.AddDefaultPolicy(policy => policy
    .WithOrigins(builder.Configuration.GetSection("Cors:AllowedOrigins").Get<string[]>() ?? ["http://localhost:5180"])
    .WithHeaders("Authorization", "Content-Type")
    .WithMethods("GET", "POST")));
builder.Services.AddHealthChecks();

var app = builder.Build();

if (app.Configuration.GetValue("Database:MigrateOnStartup", true))
{
    using var scope = app.Services.CreateScope();
    await scope.ServiceProvider.GetRequiredService<NotificationsDbContext>().Database.MigrateAsync();
}

// Binding errors (a missing or malformed query value) are client errors, not 500s.
app.UseExceptionHandler(new ExceptionHandlerOptions
{
    StatusCodeSelector = ex => ex is BadHttpRequestException bad
        ? bad.StatusCode
        : StatusCodes.Status500InternalServerError,
});
app.UseCors();
app.UseAuthentication();
app.UseAuthorization();

app.MapHealthChecks("/health").AllowAnonymous();
app.MapNotificationEndpoints();
app.MapLiveEndpoints();
app.MapAccountDataEndpoints();

await app.RunAsync();

// Exposes the implicit Program class to WebApplicationFactory in the test project.
public partial class Program;
