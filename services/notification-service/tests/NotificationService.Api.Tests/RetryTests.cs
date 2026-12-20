using NotificationService.Api.Events;

namespace NotificationService.Api.Tests;

/// <summary>Retries of a failing message handler before it is dead-lettered; the pauses are zero here.</summary>
public sealed class RetryTests
{
    private static readonly TimeSpan[] NoPauses = [TimeSpan.Zero, TimeSpan.Zero, TimeSpan.Zero];

    [Fact]
    public async Task AHandlerThatRecoversIsNotDeadLettered()
    {
        var calls = 0;
        var failures = new List<int>();

        var handled = await Retry.RunAsync(
            _ => ++calls < 3 ? throw new IOException("storage blip") : Task.CompletedTask,
            NoPauses,
            (_, attempt) => failures.Add(attempt),
            CancellationToken.None);

        Assert.True(handled);
        Assert.Equal(3, calls);
        int[] expected = [1, 2];
        Assert.Equal(expected, failures);
    }

    [Fact]
    public async Task AHandlerThatKeepsFailingGivesUpAfterTheLastPause()
    {
        var calls = 0;

        var handled = await Retry.RunAsync(
            _ => ++calls > 0 ? throw new InvalidOperationException("always") : Task.CompletedTask,
            NoPauses,
            (_, _) => { },
            CancellationToken.None);

        Assert.False(handled);
        Assert.Equal(NoPauses.Length + 1, calls);
    }

    [Fact]
    public async Task ATimeoutIsAFailureLikeAnyOther()
    {
        var calls = 0;

        var handled = await Retry.RunAsync(
            _ => ++calls == 1 ? throw new TaskCanceledException("The request timed out") : Task.CompletedTask,
            NoPauses,
            (_, _) => { },
            CancellationToken.None);

        Assert.True(handled);
        Assert.Equal(2, calls);
    }

    [Fact]
    public async Task ShuttingDownStopsTheAttempts()
    {
        using var stopping = new CancellationTokenSource();
        var calls = 0;

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => Retry.RunAsync(
            async token =>
            {
                calls++;
                await stopping.CancelAsync();
                token.ThrowIfCancellationRequested();
            },
            NoPauses,
            (_, _) => { },
            stopping.Token));

        Assert.Equal(1, calls);
    }
}
