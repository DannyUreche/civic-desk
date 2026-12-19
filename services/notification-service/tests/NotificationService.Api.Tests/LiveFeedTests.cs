using NotificationService.Api.Live;

namespace NotificationService.Api.Tests;

/// <summary>The per-user limit of live streams (ADR 0026), without HTTP.</summary>
public sealed class LiveFeedTests
{
    [Fact]
    public void AUserGetsAPlaceBackOnlyOncePerClosedStream()
    {
        var feed = new LiveFeed();
        var streams = Enumerable.Range(0, LiveFeed.MaxStreamsPerUser)
            .Select(_ => feed.TrySubscribe("citizen", [], ["CITIZEN"]))
            .ToList();
        Assert.All(streams, Assert.NotNull);
        Assert.Null(feed.TrySubscribe("citizen", [], ["CITIZEN"]));
        Assert.NotNull(feed.TrySubscribe("someone-else", [], ["CITIZEN"]));

        // Disposed twice (the endpoint and a test, say), a stream still frees one place only.
        streams[0]!.Dispose();
        streams[0]!.Dispose();
        streams[0] = feed.TrySubscribe("citizen", [], ["CITIZEN"]);

        Assert.NotNull(streams[0]);
        Assert.Null(feed.TrySubscribe("citizen", [], ["CITIZEN"]));

        streams.ForEach(s => s!.Dispose());
        Assert.Equal(1, feed.Count);
    }
}
