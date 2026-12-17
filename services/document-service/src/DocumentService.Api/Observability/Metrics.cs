using Prometheus;

namespace DocumentService.Api.Observability;

/// <summary>
/// Prometheus metrics (ADR 0025) on their own port, METRICS_PORT (default 9082; 0 turns them off, as in tests).
/// Caddy and the ingress only forward the application port, so /metrics is never public. prometheus-net publishes
/// the .NET meters too, named after the meter: ASP.NET Core's request duration becomes
/// <c>microsoft_aspnetcore_hosting_http_server_request_duration</c>. <see cref="AppMetrics"/> holds the service's own.
/// </summary>
public static class MetricsSetup
{
    public const int DefaultPort = 9082;

    public static WebApplicationBuilder AddCivicDeskMetrics(this WebApplicationBuilder builder)
    {
        var port = builder.Configuration.GetValue("METRICS_PORT", DefaultPort);
        if (port > 0)
        {
            // EventCounters repeat what the meters already say (and add QUIC internals): keep the meters only.
            Metrics.SuppressDefaultMetrics(new SuppressDefaultMetricOptions { SuppressEventCounters = true });
            builder.Services.AddMetricServer(options => options.Port = (ushort)port);
        }
        return builder;
    }
}

/// <summary>The service's own counters, with explicit Prometheus names (the dashboard and alerts query them).</summary>
public static class AppMetrics
{
    /// <summary>Documents analyzed by the pre-check, by classifier and outcome (completed, failed).</summary>
    public static readonly Counter DocumentsAnalyzed = Metrics.CreateCounter(
        "civicdesk_precheck_documents_total", "Documents analyzed by the pre-check", "classifier", "status");
}
