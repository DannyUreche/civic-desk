// CivicDesk document-service: document storage (MinIO/S3 + PostgreSQL metadata).
// Later phases add OCR + AI pre-check and PDF certificates.

using Anthropic;
using Amazon.Runtime;
using Amazon.S3;
using DocumentService.Api.Assistant;
using DocumentService.Api.Auth;
using DocumentService.Api.Autofill;
using DocumentService.Api.Cases;
using DocumentService.Api.Certificates;
using DocumentService.Api.Copilot;
using DocumentService.Api.Messaging;
using DocumentService.Api.Configuration;
using DocumentService.Api.Observability;
using DocumentService.Api.Documents;
using DocumentService.Api.Dossiers;
using DocumentService.Api.PreCheck;
using DocumentService.Api.Privacy;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

// Local development: secrets come from the repository's git-ignored .env file.
if (Environment.GetEnvironmentVariable("ASPNETCORE_ENVIRONMENT") == "Development")
{
    DotEnv.LoadFromRepositoryRoot();
}

var builder = WebApplication.CreateBuilder(args);
builder.AddCivicDeskTracing();
builder.AddCivicDeskMetrics();

builder.Services.Configure<StorageOptions>(builder.Configuration.GetSection(StorageOptions.Section));
builder.Services.PostConfigure<StorageOptions>(storage =>
{
    // Locally the MinIO root user from .env; in the cloud real credentials come from configuration.
    if (string.IsNullOrEmpty(storage.AccessKey))
    {
        storage.AccessKey = builder.Configuration["MINIO_ROOT_USER"] ?? "";
    }

    if (string.IsNullOrEmpty(storage.SecretKey))
    {
        storage.SecretKey = builder.Configuration["MINIO_ROOT_PASSWORD"] ?? "";
    }
});
builder.Services.Configure<AuthOptions>(builder.Configuration.GetSection(AuthOptions.Section));
builder.Services.Configure<CaseServiceOptions>(builder.Configuration.GetSection(CaseServiceOptions.Section));

builder.Services.Configure<PreCheckOptions>(builder.Configuration.GetSection(PreCheckOptions.Section));
builder.Services.PostConfigure<PreCheckOptions>(preCheck =>
{
    if (string.IsNullOrEmpty(preCheck.HashKey))
    {
        preCheck.HashKey = builder.Configuration["PRECHECK_HASH_KEY"] ?? "";
    }
});
builder.Services.Configure<RabbitOptions>(builder.Configuration.GetSection(RabbitOptions.Section));
builder.Services.PostConfigure<RabbitOptions>(rabbit =>
{
    if (string.IsNullOrEmpty(rabbit.User))
    {
        rabbit.User = builder.Configuration["RABBITMQ_USER"] ?? "guest";
    }

    if (string.IsNullOrEmpty(rabbit.Password))
    {
        rabbit.Password = builder.Configuration["RABBITMQ_PASSWORD"] ?? "guest";
    }
});

// --- Database (metadata) ---
var connectionString = builder.Configuration.GetConnectionString("Documents")
    ?? $"Host=localhost;Port={builder.Configuration["POSTGRES_HOST_PORT"] ?? "5442"};Database=document_db;"
       + $"Username=document_user;Password={builder.Configuration["DOCUMENT_DB_PASSWORD"]}";
builder.Services.AddDbContext<DocumentsDbContext>(options => options.UseNpgsql(connectionString));

// --- Object storage (file bytes) ---
builder.Services.AddSingleton<IAmazonS3>(sp =>
{
    var storage = sp.GetRequiredService<IOptions<StorageOptions>>().Value;
    var config = new AmazonS3Config
    {
        ServiceURL = storage.ServiceUrl,
        ForcePathStyle = true, // MinIO uses http://host/bucket/key, not bucket.host
        AuthenticationRegion = "us-east-1",
    };
    return new AmazonS3Client(new BasicAWSCredentials(storage.AccessKey, storage.SecretKey), config);
});
builder.Services.AddSingleton<IDocumentStorage, S3DocumentStorage>();

// --- Automatic pre-check (ADR 0013): OCR, field checks, classification ---
builder.Services.AddSingleton<IOcrEngine, TesseractOcrEngine>();
builder.Services.AddSingleton<TextExtractor>();
builder.Services.AddSingleton<HeuristicClassifier>();
var classifier = builder.Configuration["PreCheck:Classifier"] ?? "Auto";
var anthropicKey = builder.Configuration["ANTHROPIC_API_KEY"];
var useClaude = classifier == "Claude" || (classifier == "Auto" && !string.IsNullOrWhiteSpace(anthropicKey));
if (useClaude)
{
    builder.Services.AddSingleton(_ => new AnthropicClient { ApiKey = anthropicKey });
    builder.Services.AddSingleton<IDocumentClassifier, ClaudeClassifier>();
    builder.Services.AddSingleton<IDossierClassifier, ClaudeDossierClassifier>();
}
else
{
    builder.Services.AddSingleton<IDocumentClassifier>(sp => sp.GetRequiredService<HeuristicClassifier>());
    builder.Services.AddSingleton<IDossierClassifier>(sp => sp.GetRequiredService<HeuristicDossierClassifier>());
}

// --- Dossiers (ADR 0018): the same text extraction, a classifier for the dossier document kinds ---
builder.Services.AddSingleton<HeuristicDossierClassifier>();
builder.Services.AddScoped<DossierChecker>();

builder.Services.AddScoped<DocumentAnalyzer>();
builder.Services.AddHostedService<CaseSubmittedConsumer>();

// --- Certificates (ADR 0014) ---
builder.Services.Configure<CertificateOptions>(builder.Configuration.GetSection(CertificateOptions.Section));
builder.Services.AddScoped<CertificateIssuer>();
builder.Services.Configure<CertificateSigningOptions>(builder.Configuration.GetSection(CertificateSigningOptions.Section));
builder.Services.PostConfigure<CertificateSigningOptions>(signing =>
{
    signing.Key ??= builder.Configuration["CERTIFICATE_SIGNING_KEY"];
    signing.Password ??= builder.Configuration["CERTIFICATE_SIGNING_PASSWORD"];
});
builder.Services.AddSingleton<CertificateSigner>();
builder.Services.AddHostedService<CaseApprovedConsumer>();

// --- The citizen's own data: export and erasure (ADR 0023) ---
builder.Services.AddScoped<AccountEraser>();
builder.Services.AddHostedService<AccountErasedConsumer>();
builder.Services.AddCertificateRateLimits();

// --- Citizen assistant (ADR 0020) ---
builder.Services.AddSingleton<KeywordAssistant>();
if (useClaude)
{
    builder.Services.AddSingleton<ICitizenAssistant, ClaudeAssistant>();
}
else
{
    builder.Services.AddSingleton<ICitizenAssistant>(sp => sp.GetRequiredService<KeywordAssistant>());
}

builder.Services.AddAssistantRateLimit();

// --- Clerk copilot (ADR 0028): points by rules, summary and draft by Claude when a key is set ---
if (useClaude)
{
    builder.Services.AddSingleton<ICopilotWriter, ClaudeCopilotWriter>();
}
else
{
    builder.Services.AddSingleton<ICopilotWriter, RulesCopilotWriter>();
}
builder.Services.AddAutofillRateLimit();
builder.Services.AddUploadRateLimit();
// Every limit answers like the other errors: a problem with a stable code that the web app translates.
builder.Services.AddRateLimiter(o => o.OnRejected = (context, _) => new ValueTask(
    TypedResults.Problem(
        detail: "Too many requests. Please try again in a minute.",
        statusCode: StatusCodes.Status429TooManyRequests,
        extensions: new Dictionary<string, object?> { ["code"] = "TOO_MANY_REQUESTS" })
    .ExecuteAsync(context.HttpContext)));

// --- case-service client ---
builder.Services.AddMemoryCache();
builder.Services.AddHttpClient<ICaseServiceClient, HttpCaseServiceClient>((sp, http) =>
{
    http.BaseAddress = new Uri(sp.GetRequiredService<IOptions<CaseServiceOptions>>().Value.BaseUrl);
    http.Timeout = TimeSpan.FromSeconds(10);
});

// --- Security: Keycloak JWTs, same realm as case-service ---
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

        options.SaveToken = true; // needed to call case-service on the user's behalf
        // As case-service (Spring's default): a token stops working a minute after it expires, not five
        // (JwtBearer's default), so a disabled account loses access sooner.
        options.TokenValidationParameters.ClockSkew = TimeSpan.FromMinutes(1);
        options.MapInboundClaims = false; // keep Keycloak claim names (sub, realm_access, ...)
        options.Events = new JwtBearerEvents
        {
            OnTokenValidated = context =>
            {
                KeycloakRoles.AddRoleClaims(context.Principal!);
                return Task.CompletedTask;
            },
        };
    });
// Deny by default: an endpoint without its own rule needs a signed-in user; public ones say AllowAnonymous.
builder.Services.AddAuthorizationBuilder()
    .SetFallbackPolicy(new AuthorizationPolicyBuilder().RequireAuthenticatedUser().Build())
    .AddPolicy(KeycloakRoles.Citizen, policy => policy.RequireRole(KeycloakRoles.Citizen))
    .AddPolicy(KeycloakRoles.Staff, policy => policy.RequireRole(KeycloakRoles.Clerk, KeycloakRoles.HeadOfDepartment))
    .AddPolicy(KeycloakRoles.Employer, policy => policy.RequireRole(KeycloakRoles.Employer));

builder.Services.Configure<FormOptions>(o => o.MultipartBodyLengthLimit = DocumentEndpoints.MaxUploadBytes);
builder.WebHost.ConfigureKestrel(k => k.Limits.MaxRequestBodySize = DocumentEndpoints.MaxUploadBytes + 1024 * 1024);

builder.Services.AddProblemDetails();
builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddCors(options => options.AddDefaultPolicy(policy => policy
    .WithOrigins(builder.Configuration.GetSection("Cors:AllowedOrigins").Get<string[]>() ?? ["http://localhost:5180"])
    .WithHeaders("Authorization", "Content-Type")
    .WithMethods("GET", "POST", "PUT", "DELETE")));
builder.Services.AddHealthChecks();

var app = builder.Build();

if (string.IsNullOrEmpty(app.Services.GetRequiredService<IOptions<PreCheckOptions>>().Value.HashKey))
{
    throw new InvalidOperationException("PRECHECK_HASH_KEY is not configured (see .env.example)");
}

if (app.Configuration.GetValue("Database:MigrateOnStartup", true))
{
    using var scope = app.Services.CreateScope();
    await scope.ServiceProvider.GetRequiredService<DocumentsDbContext>().Database.MigrateAsync();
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
app.UseRateLimiter();

app.MapHealthChecks("/health").AllowAnonymous();
app.MapDocumentEndpoints();
app.MapStaffDocumentEndpoints();
app.MapPreCheckEndpoints();
app.MapCertificateEndpoints();
app.MapDossierEndpoints();
app.MapAssistantEndpoints();
app.MapAutofillEndpoints();
app.MapCopilotEndpoints();
app.MapAccountDataEndpoints();

await app.RunAsync();

// Exposes the implicit Program class to WebApplicationFactory in the test project.
public partial class Program;
