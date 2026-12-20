using System.Net;
using System.Net.Http.Json;
using Microsoft.Extensions.DependencyInjection;
using NotificationService.Api.Events;
using NotificationService.Api.Notifications;
using NotificationService.Api.Tests.Infrastructure;

namespace NotificationService.Api.Tests;

[Collection(NotificationServiceFixtureGroup.Name)]
public sealed class NotificationApiTests(NotificationServiceFactory factory)
{
    private static readonly string[] Citizen = ["CITIZEN"];
    private static readonly string[] Clerk = ["CLERK"];
    private static readonly string[] Head = ["CLERK", "HEAD_OF_DEPARTMENT"];

    [Fact]
    public async Task CitizenSeesOnlyTheirOwnNotifications()
    {
        var mine = await StoreAsync(TestEvents.Case("CASE_SUBMITTED", applicantId: "api-citizen-a"));
        await StoreAsync(TestEvents.Case("CASE_SUBMITTED", applicantId: "api-citizen-b"));
        using var client = factory.ClientFor("api-citizen-a", Citizen);

        var list = await client.GetFromJsonAsync<List<NotificationResponse>>("/api/notifications");

        var item = Assert.Single(list!);
        Assert.Equal(mine.CaseId, item.CaseId);
        Assert.False(item.Read);
        Assert.Equal("Request CD-2026-000042 has been registered", item.TitleEn);
    }

    [Fact]
    public async Task DepartmentNotificationsReachOnlyHeadsOfThatDepartment()
    {
        var department = "DEPT-" + Guid.NewGuid().ToString("N")[..8];
        await StoreAsync(TestEvents.Case("CASE_DECISION_PROPOSED", department: department));

        using var head = factory.ClientFor("api-head", Head, department);
        using var clerk = factory.ClientFor("api-clerk", Clerk, department);
        using var otherHead = factory.ClientFor("api-other-head", Head, "OTHER");

        Assert.Single((await head.GetFromJsonAsync<List<NotificationResponse>>("/api/notifications"))!);
        Assert.Empty((await clerk.GetFromJsonAsync<List<NotificationResponse>>("/api/notifications"))!);
        Assert.Empty((await otherHead.GetFromJsonAsync<List<NotificationResponse>>("/api/notifications"))!);
    }

    [Fact]
    public async Task ReadStateIsPerUser()
    {
        var department = "DEPT-" + Guid.NewGuid().ToString("N")[..8];
        await StoreAsync(TestEvents.Case("CASE_DECISION_PROPOSED", department: department));
        await StoreAsync(TestEvents.Case("CASE_SLA_BREACHED", department: department));
        using var headA = factory.ClientFor("api-head-a", Head, department);
        using var headB = factory.ClientFor("api-head-b", Head, department);

        Assert.Equal(2, (await headA.GetFromJsonAsync<UnreadCount>("/api/notifications/unread-count"))!.Count);
        var first = (await headA.GetFromJsonAsync<List<NotificationResponse>>("/api/notifications"))![0];

        var read = await headA.PostAsync(new Uri($"/api/notifications/{first.Id}/read", UriKind.Relative), null);
        Assert.Equal(HttpStatusCode.NoContent, read.StatusCode);
        // Marking twice is harmless.
        Assert.Equal(HttpStatusCode.NoContent,
            (await headA.PostAsync(new Uri($"/api/notifications/{first.Id}/read", UriKind.Relative), null)).StatusCode);

        Assert.Equal(1, (await headA.GetFromJsonAsync<UnreadCount>("/api/notifications/unread-count"))!.Count);
        Assert.Single((await headA.GetFromJsonAsync<List<NotificationResponse>>("/api/notifications?unreadOnly=true"))!);
        Assert.Equal(2, (await headB.GetFromJsonAsync<UnreadCount>("/api/notifications/unread-count"))!.Count);

        await headA.PostAsync(new Uri("/api/notifications/read-all", UriKind.Relative), null);
        Assert.Equal(0, (await headA.GetFromJsonAsync<UnreadCount>("/api/notifications/unread-count"))!.Count);
        Assert.Equal(2, (await headB.GetFromJsonAsync<UnreadCount>("/api/notifications/unread-count"))!.Count);
    }

    [Fact]
    public async Task SomeoneElsesNotificationAnswers404()
    {
        await StoreAsync(TestEvents.Case("CASE_SUBMITTED", applicantId: "api-owner"));
        using var owner = factory.ClientFor("api-owner", Citizen);
        var id = (await owner.GetFromJsonAsync<List<NotificationResponse>>("/api/notifications"))![0].Id;
        using var stranger = factory.ClientFor("api-stranger", Citizen);

        var response = await stranger.PostAsync(new Uri($"/api/notifications/{id}/read", UriKind.Relative), null);

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Fact]
    public async Task AnonymousCallsAreRejected()
    {
        using var client = factory.CreateClient();

        var response = await client.GetAsync(new Uri("/api/notifications", UriKind.Relative));

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task MarkingReadSeveralTimesAtOnceIsHarmless()
    {
        // Two tabs, a double click, or a notification opened while "mark all as read" runs.
        for (var i = 0; i < 3; i++)
        {
            await StoreAsync(TestEvents.Case("CASE_SUBMITTED", applicantId: "api-citizen-twice"));
        }

        using var client = factory.ClientFor("api-citizen-twice", Citizen);
        var list = await client.GetFromJsonAsync<List<NotificationResponse>>("/api/notifications");

        var responses = await Task.WhenAll(list!
            .SelectMany(n => Enumerable.Range(0, 8).Select(_ => client.PostAsync($"/api/notifications/{n.Id}/read", null)))
            .Concat(Enumerable.Range(0, 4).Select(_ => client.PostAsync("/api/notifications/read-all", null))));

        try
        {
            Assert.All(responses, r => Assert.Equal(HttpStatusCode.NoContent, r.StatusCode));
            Assert.Equal(0, (await client.GetFromJsonAsync<UnreadCount>("/api/notifications/unread-count"))!.Count);
        }
        finally
        {
            foreach (var response in responses)
            {
                response.Dispose();
            }
        }
    }

    private async Task<CaseEventMessage> StoreAsync(CaseEventMessage e)
    {
        await using var scope = factory.Services.CreateAsyncScope();
        await scope.ServiceProvider.GetRequiredService<CaseEventProcessor>().HandleAsync(e, CancellationToken.None);
        return e;
    }
}
