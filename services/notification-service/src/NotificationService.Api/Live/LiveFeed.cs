using System.Collections.Concurrent;
using System.Threading.Channels;
using NotificationService.Api.Notifications;

namespace NotificationService.Api.Live;

/// <summary>What a connected browser is told: a notification for it exists, about this case (ADR 0026).</summary>
public sealed record LiveEvent(Guid NotificationId, string EventType, Guid CaseId, string? RegistrationNumber, string Link);

/// <summary>
/// Fan-out of new notifications to the browsers connected to this instance (ADR 0026). A subscriber sees exactly
/// what its inbox would list: notifications addressed to the user, or to a department and role the user has.
/// The queue per subscriber is bounded and drops the oldest event: a slow tab must never hold up the consumer.
/// </summary>
public sealed class LiveFeed
{
    private const int QueueSize = 64;
    private readonly ConcurrentDictionary<Guid, Subscriber> _subscribers = new();

    public int Count => _subscribers.Count;

    public Subscription Subscribe(string userId, IReadOnlyCollection<string> departments, IReadOnlyCollection<string> roles)
    {
        var channel = Channel.CreateBounded<LiveEvent>(new BoundedChannelOptions(QueueSize)
        {
            FullMode = BoundedChannelFullMode.DropOldest,
            SingleReader = true,
        });
        var id = Guid.NewGuid();
        _subscribers[id] = new Subscriber(userId, departments, roles, channel.Writer);
        return new Subscription(channel.Reader, () =>
        {
            _subscribers.TryRemove(id, out _);
            channel.Writer.TryComplete();
        });
    }

    public void Publish(IEnumerable<Notification> notifications)
    {
        foreach (var n in notifications)
        {
            var live = new LiveEvent(n.Id, n.EventType, n.CaseId, n.RegistrationNumber, n.Link);
            foreach (var subscriber in _subscribers.Values.Where(s => s.Sees(n)))
            {
                subscriber.Writer.TryWrite(live);
            }
        }
    }

    private sealed record Subscriber(
        string UserId, IReadOnlyCollection<string> Departments, IReadOnlyCollection<string> Roles, ChannelWriter<LiveEvent> Writer)
    {
        // Same rule as the inbox query (NotificationEndpoints.VisibleTo).
        public bool Sees(Notification n) =>
            n.RecipientUserId == UserId
            || (n.RecipientDepartment is not null && Departments.Contains(n.RecipientDepartment)
                && n.RecipientRole is not null && Roles.Contains(n.RecipientRole));
    }
}

public sealed class Subscription(ChannelReader<LiveEvent> reader, Action unsubscribe) : IDisposable
{
    public ChannelReader<LiveEvent> Reader { get; } = reader;

    public void Dispose() => unsubscribe();
}
