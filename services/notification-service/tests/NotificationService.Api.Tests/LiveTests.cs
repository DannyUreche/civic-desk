using System.Globalization;
using System.Net;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using NotificationService.Api.Events;
using NotificationService.Api.Live;
using NotificationService.Api.Tests.Infrastructure;

namespace NotificationService.Api.Tests;

/// <summary>The live stream (ADR 0026): a stored notification reaches its recipient's open connection, and only theirs.</summary>
[Collection(NotificationServiceFixtureGroup.Name)]
public sealed class LiveTests(NotificationServiceFactory factory)
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    [Fact]
    public async Task NewNotificationIsPushedToTheRecipientOnly()
    {
        using var citizen = factory.ClientFor("citizen-live", ["CITIZEN"]);
        using var other = factory.ClientFor("citizen-elsewhere", ["CITIZEN"]);
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(20));

        using var mine = await OpenAsync(citizen, timeout.Token);
        using var theirs = await OpenAsync(other, timeout.Token);
        Assert.Equal("text/event-stream", mine.Response.Content.Headers.ContentType?.MediaType);

        var e = TestEvents.Case("CASE_INFO_REQUESTED", applicantId: "citizen-live");
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            Assert.True(await scope.ServiceProvider.GetRequiredService<CaseEventProcessor>().HandleAsync(e, timeout.Token));
        }

        var frame = await NextEventAsync(mine.Reader, timeout.Token);
        Assert.Equal("notification", frame.Event);
        var live = JsonSerializer.Deserialize<LiveEvent>(frame.Data, Json)!;
        Assert.Equal(e.CaseId, live.CaseId);
        Assert.Equal("CASE_INFO_REQUESTED", live.EventType);

        // The other citizen's stream stays quiet: nothing but the opening comment within a second.
        using var quiet = CancellationTokenSource.CreateLinkedTokenSource(timeout.Token);
        quiet.CancelAfter(TimeSpan.FromSeconds(1));
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => NextEventAsync(theirs.Reader, quiet.Token));
    }

    [Fact]
    public async Task ClosedStreamsLeaveTheFeed()
    {
        var feed = factory.Services.GetRequiredService<LiveFeed>();
        var before = feed.Count;
        using var client = factory.ClientFor("citizen-leaving", ["CITIZEN"]);
        using (await OpenAsync(client, CancellationToken.None))
        {
            Assert.Equal(before + 1, feed.Count);
        }

        var deadline = DateTime.UtcNow.AddSeconds(10);
        while (feed.Count > before && DateTime.UtcNow < deadline)
        {
            await Task.Delay(100);
        }

        Assert.Equal(before, feed.Count);
    }

    [Fact]
    public async Task AUserHoldsAtMostTenStreams()
    {
        var feed = factory.Services.GetRequiredService<LiveFeed>();
        using var client = factory.ClientFor("citizen-many-tabs", ["CITIZEN"]);
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(30));
        var open = new List<Connection>();
        try
        {
            for (var i = 0; i < LiveFeed.MaxStreamsPerUser; i++)
            {
                open.Add(await OpenAsync(client, timeout.Token));
            }

            using (var refused = await client.GetAsync("/api/live", HttpCompletionOption.ResponseHeadersRead, timeout.Token))
            {
                Assert.Equal(HttpStatusCode.TooManyRequests, refused.StatusCode);
                using var problem = JsonDocument.Parse(await refused.Content.ReadAsStringAsync(timeout.Token));
                Assert.Equal("TOO_MANY_REQUESTS", problem.RootElement.GetProperty("code").GetString());
            }

            // Another user is not affected.
            using var other = factory.ClientFor("citizen-one-tab", ["CITIZEN"]);
            open.Add(await OpenAsync(other, timeout.Token));

            // A closed tab frees its place.
            var before = feed.Count;
            open[0].Dispose();
            open.RemoveAt(0);
            while (feed.Count >= before)
            {
                await Task.Delay(50, timeout.Token);
            }

            open.Add(await OpenAsync(client, timeout.Token));
        }
        finally
        {
            open.ForEach(c => c.Dispose());
        }
    }

    [Fact]
    public async Task AnExpiredTokenIsRefusedInsteadOfFailing()
    {
        // JwtBearer accepts a token a little past its expiry (clock skew); the stream must not open, or fail, for it.
        using var client = factory.ClientFor("citizen-expired", ["CITIZEN"]);
        client.DefaultRequestHeaders.Add(
            TestAuthHandler.ExpiresHeader, DateTimeOffset.UtcNow.AddSeconds(-10).ToUnixTimeSeconds().ToString(CultureInfo.InvariantCulture));

        using var response = await client.GetAsync("/api/live", HttpCompletionOption.ResponseHeadersRead);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    private static async Task<Connection> OpenAsync(HttpClient client, CancellationToken ct)
    {
        var response = await client.SendAsync(
            new HttpRequestMessage(HttpMethod.Get, "/api/live"), HttpCompletionOption.ResponseHeadersRead, ct);
        response.EnsureSuccessStatusCode();
        var reader = new StreamReader(await response.Content.ReadAsStreamAsync(ct));
        // The opening frame (retry + ": connected") means the subscription exists.
        while (await reader.ReadLineAsync(ct) is { Length: > 0 })
        {
        }

        return new Connection(response, reader);
    }

    /// <summary>The next named event, skipping comments such as heartbeats.</summary>
    private static async Task<(string Event, string Data)> NextEventAsync(StreamReader reader, CancellationToken ct)
    {
        string? name = null, data = null;
        while (await reader.ReadLineAsync(ct) is { } line)
        {
            if (line.Length == 0 && name is not null && data is not null)
            {
                return (name, data);
            }

            if (line.StartsWith("event: ", StringComparison.Ordinal)) name = line["event: ".Length..];
            if (line.StartsWith("data: ", StringComparison.Ordinal)) data = line["data: ".Length..];
        }

        throw new EndOfStreamException();
    }

    private sealed record Connection(HttpResponseMessage Response, StreamReader Reader) : IDisposable
    {
        public void Dispose()
        {
            Reader.Dispose();
            Response.Dispose();
        }
    }
}
