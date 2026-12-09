using NotificationService.Api.Events;
using NotificationService.Api.Notifications;
using NotificationService.Api.Tests.Infrastructure;

namespace NotificationService.Api.Tests;

public sealed class NotificationComposerTests
{
    private static readonly DateTimeOffset Now = new(2026, 12, 9, 12, 0, 0, TimeSpan.Zero);

    [Fact]
    public void SubmittedNotifiesTheCitizenInAppAndByEmail()
    {
        var e = TestEvents.Case("CASE_SUBMITTED");

        var notification = Assert.Single(NotificationComposer.Compose(e, Now));

        Assert.Equal("citizen-1", notification.RecipientUserId);
        Assert.Equal("ion@example.com", notification.EmailTo);
        Assert.Equal(EmailStatus.Pending, notification.EmailStatus);
        Assert.Equal($"/citizen/cases/{e.CaseId}", notification.Link);
        Assert.Contains("CD-2026-000042", notification.TitleRo, StringComparison.Ordinal);
        // The deadline is shown as a Romanian date.
        Assert.Contains("20 decembrie 2026", notification.BodyRo, StringComparison.Ordinal);
        Assert.Contains("20 December 2026", notification.BodyEn, StringComparison.Ordinal);
    }

    [Fact]
    public void CitizenWithoutEmailGetsOnlyTheInAppNotification()
    {
        var notification = Assert.Single(NotificationComposer.Compose(TestEvents.Case("CASE_APPROVED", applicantEmail: null), Now));

        Assert.Null(notification.EmailTo);
        Assert.Equal(EmailStatus.None, notification.EmailStatus);
    }

    [Fact]
    public void InfoRequestCarriesTheClerksMessage()
    {
        var notification = Assert.Single(NotificationComposer.Compose(
            TestEvents.Case("CASE_INFO_REQUESTED", message: "Please upload a clearer ID copy."), Now));

        Assert.Contains("Please upload a clearer ID copy.", notification.BodyRo, StringComparison.Ordinal);
        Assert.Contains("Please upload a clearer ID copy.", notification.BodyEn, StringComparison.Ordinal);
    }

    [Fact]
    public void ProposedDecisionGoesToTheHeadsOfTheDepartmentWithoutEmail()
    {
        var notification = Assert.Single(NotificationComposer.Compose(TestEvents.Case("CASE_DECISION_PROPOSED", department: "URBANISM"), Now));

        Assert.Null(notification.RecipientUserId);
        Assert.Equal("URBANISM", notification.RecipientDepartment);
        Assert.Equal("HEAD_OF_DEPARTMENT", notification.RecipientRole);
        Assert.Equal(EmailStatus.None, notification.EmailStatus);
        Assert.StartsWith("/back-office/cases/", notification.Link, StringComparison.Ordinal);
    }

    [Fact]
    public void SlaBreachNotifiesHeadsAndTheAssignee()
    {
        var notifications = NotificationComposer.Compose(
            TestEvents.Case("CASE_SLA_BREACHED", assignee: new Person("clerk-7", "Clerk Seven")), Now);

        Assert.Equal(2, notifications.Count);
        Assert.Contains(notifications, n => n.RecipientRole == "HEAD_OF_DEPARTMENT");
        Assert.Contains(notifications, n => n.RecipientUserId == "clerk-7");
    }

    [Theory]
    [InlineData("CASE_CREATED")]
    [InlineData("CASE_PAID")]
    [InlineData("CASE_ASSIGNED")]
    [InlineData("CASE_INFO_PROVIDED")] // nobody assigned: nobody to tell
    public void OtherEventsProduceNothing(string eventType)
    {
        Assert.Empty(NotificationComposer.Compose(TestEvents.Case(eventType), Now));
    }
}
