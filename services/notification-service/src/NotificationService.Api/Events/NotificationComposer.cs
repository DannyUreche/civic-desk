using System.Globalization;
using NotificationService.Api.Notifications;

namespace NotificationService.Api.Events;

/// <summary>
/// Decides who hears about a case event and with which words. Pure: no I/O, easy to unit test.
/// Citizens get in-app + email; staff get in-app only (ADR 0012).
/// </summary>
public static class NotificationComposer
{
    public const string HeadOfDepartment = "HEAD_OF_DEPARTMENT";

    private static readonly CultureInfo Ro = CultureInfo.GetCultureInfo("ro-RO");
    private static readonly CultureInfo En = CultureInfo.GetCultureInfo("en-GB");
    private static readonly TimeZoneInfo Romania = TimeZoneInfo.FindSystemTimeZoneById("Europe/Bucharest");

    public static IReadOnlyList<Notification> Compose(CaseEventMessage e, DateTimeOffset now)
    {
        var number = e.RegistrationNumber ?? "";
        var nameRo = e.RequestTypeName.Ro;
        var nameEn = e.RequestTypeName.En;
        var citizenLink = $"/citizen/cases/{e.CaseId}";
        var staffLink = $"/back-office/cases/{e.CaseId}";
        var messageRo = string.IsNullOrWhiteSpace(e.Message) ? "" : $"\n\nMesajul funcționarului:\n{e.Message}";
        var messageEn = string.IsNullOrWhiteSpace(e.Message) ? "" : $"\n\nMessage from the clerk:\n{e.Message}";

        Notification ToCitizen(string titleRo, string titleEn, string bodyRo, string bodyEn) =>
            New(e, now, titleRo, titleEn, bodyRo, bodyEn, citizenLink, userId: e.Applicant.Id, email: e.Applicant.Email);

        Notification ToUser(Person person, string titleRo, string titleEn, string bodyRo, string bodyEn) =>
            New(e, now, titleRo, titleEn, bodyRo, bodyEn, staffLink, userId: person.Id);

        Notification ToHeads(string titleRo, string titleEn, string bodyRo, string bodyEn) =>
            New(e, now, titleRo, titleEn, bodyRo, bodyEn, staffLink, department: e.Department, role: HeadOfDepartment);

        switch (e.EventType)
        {
            case "CASE_SUBMITTED":
                return
                [
                    ToCitizen(
                        $"Cererea {number} a fost înregistrată",
                        $"Request {number} has been registered",
                        $"Cererea „{nameRo}” a fost înregistrată cu numărul {number}. Termenul de soluționare este {Date(e.SlaDueAt, Ro)}.",
                        $"Your request \"{nameEn}\" has been registered as {number}. It will be processed by {Date(e.SlaDueAt, En)}."),
                ];
            case "CASE_INFO_REQUESTED":
                return
                [
                    ToCitizen(
                        $"Cererea {number} necesită completări",
                        $"Request {number} needs more information",
                        $"Pentru a continua analiza cererii „{nameRo}”, vă rugăm să trimiteți completările din pagina cererii. Termenul este suspendat până la răspunsul dumneavoastră.{messageRo}",
                        $"To continue reviewing \"{nameEn}\", please send the requested information from the request page. The deadline is paused until you answer.{messageEn}"),
                ];
            case "CASE_APPROVED":
                return
                [
                    ToCitizen(
                        $"Cererea {number} a fost aprobată",
                        $"Request {number} has been approved",
                        $"Cererea „{nameRo}” a fost aprobată. Certificatul poate fi descărcat din pagina cererii.",
                        $"Your request \"{nameEn}\" has been approved. The certificate can be downloaded from the request page."),
                ];
            case "CASE_REJECTED":
                return
                [
                    ToCitizen(
                        $"Cererea {number} a fost respinsă",
                        $"Request {number} has been rejected",
                        $"Cererea „{nameRo}” a fost respinsă.{messageRo}",
                        $"Your request \"{nameEn}\" has been rejected.{messageEn}"),
                ];
            case "CASE_INFO_PROVIDED" when e.Assignee is not null:
                return
                [
                    ToUser(e.Assignee,
                        $"Completări primite pentru {number}",
                        $"Information received for {number}",
                        $"{e.Applicant.Name} a trimis completările solicitate.",
                        $"{e.Applicant.Name} sent the requested information."),
                ];
            case "CASE_RETURNED_FOR_REVIEW" when e.Assignee is not null:
                return
                [
                    ToUser(e.Assignee,
                        $"Cererea {number} a fost returnată",
                        $"Request {number} was returned",
                        $"{e.Actor.Name} a returnat propunerea pentru reanalizare.",
                        $"{e.Actor.Name} returned the proposal for review."),
                ];
            case "CASE_DECISION_PROPOSED":
                return
                [
                    ToHeads(
                        $"Propunere de aprobat: {number}",
                        $"Proposal to approve: {number}",
                        $"{e.Actor.Name} a propus o decizie pentru cererea „{nameRo}”.",
                        $"{e.Actor.Name} proposed a decision on \"{nameEn}\"."),
                ];
            case "CASE_SLA_BREACHED":
                var heads = ToHeads(
                    $"Termen depășit: {number}",
                    $"Deadline exceeded: {number}",
                    $"Cererea „{nameRo}” a depășit termenul legal ({Date(e.SlaDueAt, Ro)}).",
                    $"Request \"{nameEn}\" is past its legal deadline ({Date(e.SlaDueAt, En)}).");
                return e.Assignee is null
                    ? [heads]
                    : [heads, ToUser(e.Assignee, heads.TitleRo, heads.TitleEn, heads.BodyRo, heads.BodyEn)];
            default:
                return []; // drafts, payments, internal steps: nobody needs a notification
        }
    }

    private static Notification New(CaseEventMessage e, DateTimeOffset now, string titleRo, string titleEn,
        string bodyRo, string bodyEn, string link, string? userId = null, string? department = null,
        string? role = null, string? email = null) => new()
        {
            Id = Guid.NewGuid(),
            EventId = e.EventId,
            EventType = e.EventType,
            CaseId = e.CaseId,
            RegistrationNumber = e.RegistrationNumber,
            RecipientUserId = userId,
            RecipientDepartment = department,
            RecipientRole = role,
            TitleRo = titleRo,
            TitleEn = titleEn,
            BodyRo = bodyRo,
            BodyEn = bodyEn,
            Link = link,
            CreatedAt = now,
            EmailTo = string.IsNullOrWhiteSpace(email) ? null : email,
            EmailStatus = string.IsNullOrWhiteSpace(email) ? EmailStatus.None : EmailStatus.Pending,
            EmailNextAttemptAt = string.IsNullOrWhiteSpace(email) ? null : now,
        };

    private static string Date(DateTimeOffset? value, CultureInfo culture) =>
        value is null ? "—" : TimeZoneInfo.ConvertTime(value.Value, Romania).ToString("d MMMM yyyy", culture);
}
