namespace NotificationService.Api.Events;

/// <summary>
/// Runs a message handler again after short pauses when it fails, so a database or storage blip does not send an
/// event to the dead-letter queue, where nobody replays it. Handlers are idempotent: deliveries are at least once
/// (ADR 0011). A timeout counts as a failure; only the service shutting down stops the attempts.
/// </summary>
public static class Retry
{
    /// <summary>Pauses before the second, third and fourth attempt (about 20 seconds in all).</summary>
    public static readonly IReadOnlyList<TimeSpan> Delays =
        [TimeSpan.FromSeconds(1), TimeSpan.FromSeconds(5), TimeSpan.FromSeconds(15)];

    /// <summary>
    /// True once <paramref name="attempt"/> succeeds; false when the attempt after the last pause fails too.
    /// <paramref name="failed"/> hears every failure with its number (1 to <c>delays.Count + 1</c>).
    /// </summary>
    public static async Task<bool> RunAsync(
        Func<CancellationToken, Task> attempt,
        IReadOnlyList<TimeSpan> delays,
        Action<Exception, int> failed,
        CancellationToken ct)
    {
        for (var number = 1; ; number++)
        {
            try
            {
                await attempt(ct);
                return true;
            }
            catch (Exception ex) when (!ct.IsCancellationRequested)
            {
                failed(ex, number);
                if (number > delays.Count)
                {
                    return false;
                }
            }

            await Task.Delay(delays[number - 1], ct);
        }
    }
}
