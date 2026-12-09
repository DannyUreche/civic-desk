using Npgsql;
using OpenTelemetry.Exporter;
using OpenTelemetry.Resources;
using OpenTelemetry.Trace;

namespace NotificationService.Api.Observability;

/// <summary>
/// Distributed tracing (ADR 0015). ASP.NET Core always reads the W3C traceparent header and RabbitMQ.Client
/// reads it from message headers, so a request started in case-service continues here. Spans are exported
/// over OTLP (HTTP) only when TRACING_ENABLED=true, to OTEL_EXPORTER_OTLP_ENDPOINT (default http://localhost:4318).
/// </summary>
public static class Tracing
{
    public const string ServiceName = "notification-service";

    public static WebApplicationBuilder AddCivicDeskTracing(this WebApplicationBuilder builder)
    {
        if (!builder.Configuration.GetValue("TRACING_ENABLED", false))
        {
            return builder;
        }

        var endpoint = (builder.Configuration["OTEL_EXPORTER_OTLP_ENDPOINT"] ?? "http://localhost:4318").TrimEnd('/');
        var environment = builder.Configuration["DEPLOYMENT_ENVIRONMENT"] ?? "local";

        builder.Services.AddOpenTelemetry()
            .ConfigureResource(resource => resource
                .AddService(ServiceName)
                .AddAttributes([new("deployment.environment.name", environment)]))
            .WithTracing(tracing => tracing
                .SetSampler(new ParentBasedSampler(new AlwaysOnSampler()))
                // Health probes run every few seconds and would bury the real requests.
                .AddAspNetCoreInstrumentation(options =>
                    options.Filter = context => !context.Request.Path.StartsWithSegments("/health"))
                .AddHttpClientInstrumentation()
                .AddNpgsql()
                .AddSource("RabbitMQ.Client.Subscriber")
                .AddOtlpExporter(otlp =>
                {
                    // Same endpoint variable as case-service (Spring Boot), which also uses OTLP over HTTP.
                    otlp.Protocol = OtlpExportProtocol.HttpProtobuf;
                    otlp.Endpoint = new Uri($"{endpoint}/v1/traces");
                }));
        return builder;
    }
}
