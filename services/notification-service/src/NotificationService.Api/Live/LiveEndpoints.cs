using System.Text.Json;
using NotificationService.Api.Auth;

namespace NotificationService.Api.Live;

/// <summary>
/// <c>GET /api/live</c>: a Server-Sent Events stream of the user's new notifications (ADR 0026). The browser reads it
/// with fetch, so the token travels in the Authorization header as for every other call. The stream ends when the
/// token expires: the client reconnects with a fresh one, so a revoked user does not keep listening.
/// </summary>
public static class LiveEndpoints
{
    /// <summary>Under the 60 s idle timeouts of common proxies.</summary>
    public static readonly TimeSpan Heartbeat = TimeSpan.FromSeconds(25);

    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public static void MapLiveEndpoints(this IEndpointRouteBuilder app) =>
        app.MapGet("/api/live", Stream).RequireAuthorization();

    private static async Task Stream(HttpContext http, LiveFeed feed, TimeProvider time, CancellationToken aborted)
    {
        var user = http.User;
        var expiresAt = long.TryParse(user.FindFirst("exp")?.Value, out var exp)
            ? DateTimeOffset.FromUnixTimeSeconds(exp)
            : time.GetUtcNow().AddMinutes(5);
        var untilExpiry = expiresAt - time.GetUtcNow();
        if (untilExpiry <= TimeSpan.Zero)
        {
            // Accepted within the clock skew but already expired: the client retries with its renewed token.
            await TypedResults.Problem(statusCode: StatusCodes.Status401Unauthorized).ExecuteAsync(http);
            return;
        }

        using var subscription = feed.TrySubscribe(user.UserId(), user.Departments().ToList(), user.Roles().ToList());
        if (subscription is null)
        {
            await TypedResults.Problem(
                    detail: "Too many open live streams for this user.",
                    statusCode: StatusCodes.Status429TooManyRequests,
                    extensions: new Dictionary<string, object?> { ["code"] = "TOO_MANY_REQUESTS" })
                .ExecuteAsync(http);
            return;
        }

        using var lifetime = CancellationTokenSource.CreateLinkedTokenSource(aborted);
        lifetime.CancelAfter(untilExpiry);

        http.Response.ContentType = "text/event-stream";
        http.Response.Headers.CacheControl = "no-cache";
        // Proxies such as nginx would otherwise buffer the stream.
        http.Response.Headers["X-Accel-Buffering"] = "no";
        await http.Response.WriteAsync("retry: 5000\n: connected\n\n", lifetime.Token);
        await http.Response.Body.FlushAsync(lifetime.Token);

        try
        {
            while (!lifetime.IsCancellationRequested)
            {
                using var beat = CancellationTokenSource.CreateLinkedTokenSource(lifetime.Token);
                beat.CancelAfter(Heartbeat);
                string frame;
                try
                {
                    var live = await subscription.Reader.ReadAsync(beat.Token);
                    frame = $"event: notification\ndata: {JsonSerializer.Serialize(live, Json)}\n\n";
                }
                catch (OperationCanceledException) when (!lifetime.IsCancellationRequested)
                {
                    frame = ": heartbeat\n\n";
                }

                await http.Response.WriteAsync(frame, lifetime.Token);
                await http.Response.Body.FlushAsync(lifetime.Token);
            }
        }
        catch (OperationCanceledException)
        {
            // The client went away or the token expired: both end the stream normally.
        }
    }
}
