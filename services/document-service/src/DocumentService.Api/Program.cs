// CivicDesk document-service: document storage (MinIO/S3 + PostgreSQL metadata).
// Later phases add OCR + AI pre-check and PDF certificates.

using Amazon.Runtime;
using Amazon.S3;
using DocumentService.Api.Auth;
using DocumentService.Api.Cases;
using DocumentService.Api.Configuration;
using DocumentService.Api.Documents;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

// Local development: secrets come from the repository's git-ignored .env file.
if (Environment.GetEnvironmentVariable("ASPNETCORE_ENVIRONMENT") == "Development")
{
    DotEnv.LoadFromRepositoryRoot();
}

var builder = WebApplication.CreateBuilder(args);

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

// --- case-service client ---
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
        options.SaveToken = true; // needed to call case-service on the user's behalf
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
builder.Services.AddAuthorizationBuilder()
    .AddPolicy(KeycloakRoles.Citizen, policy => policy.RequireRole(KeycloakRoles.Citizen))
    .AddPolicy(KeycloakRoles.Staff, policy => policy.RequireRole(KeycloakRoles.Clerk, KeycloakRoles.HeadOfDepartment));

builder.Services.Configure<FormOptions>(o => o.MultipartBodyLengthLimit = DocumentEndpoints.MaxUploadBytes);
builder.WebHost.ConfigureKestrel(k => k.Limits.MaxRequestBodySize = DocumentEndpoints.MaxUploadBytes + 1024 * 1024);

builder.Services.AddProblemDetails();
builder.Services.AddSingleton(TimeProvider.System);
builder.Services.AddCors(options => options.AddDefaultPolicy(policy => policy
    .WithOrigins(builder.Configuration.GetSection("Cors:AllowedOrigins").Get<string[]>() ?? ["http://localhost:5180"])
    .WithHeaders("Authorization", "Content-Type")
    .WithMethods("GET", "POST", "DELETE")));
builder.Services.AddHealthChecks();

var app = builder.Build();

if (app.Configuration.GetValue("Database:MigrateOnStartup", true))
{
    using var scope = app.Services.CreateScope();
    await scope.ServiceProvider.GetRequiredService<DocumentsDbContext>().Database.MigrateAsync();
}

app.UseExceptionHandler();
app.UseCors();
app.UseAuthentication();
app.UseAuthorization();

app.MapHealthChecks("/health");
app.MapDocumentEndpoints();
app.MapStaffDocumentEndpoints();

await app.RunAsync();

// Exposes the implicit Program class to WebApplicationFactory in the test project.
public partial class Program;
