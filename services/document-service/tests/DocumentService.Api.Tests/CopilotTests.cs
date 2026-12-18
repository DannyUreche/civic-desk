using System.Text.Json;
using DocumentService.Api.Cases;
using DocumentService.Api.Copilot;
using DocumentService.Api.PreCheck;

namespace DocumentService.Api.Tests;

/// <summary>The copilot's rules and what it lets the model see (ADR 0028).</summary>
public sealed class CopilotTests
{
    private static readonly LocalizedText Label = new("Act de identitate", "Identity card");

    [Fact]
    public void MissingRequiredDocumentsComeFirstThenWarnings()
    {
        var report = new PreCheckReport("NEEDS_ATTENTION", 1,
        [
            new DocumentPreCheck(Guid.NewGuid(), "deed.pdf", "PROPERTY_DEED", "COMPLETED", "PROPERTY_DEED", 0.9, "heuristic", null, null,
                [new Finding("TYPE_MATCH", "INFO"), new Finding("NUMBER_NOT_FOUND", "WARNING", "cadastralNumber")]),
        ]);
        IReadOnlyList<RequiredDocumentRule> rules =
        [
            new("ID_CARD", Label, true, ["image/png"], 5),
            new("PHOTO", Label, false, ["image/png"], 5),
            new("PROPERTY_DEED", Label, true, ["application/pdf"], 5),
        ];

        var points = CopilotEndpoints.Points(report, rules);

        Assert.Equal(
            [new CopilotPoint("MISSING_DOCUMENT", "ID_CARD"), new CopilotPoint("NUMBER_NOT_FOUND", "PROPERTY_DEED", "cadastralNumber", "deed.pdf")],
            points);
    }

    [Fact]
    public void TheModelSeesTextFieldsWithEveryDigitMasked()
    {
        var form = JsonSerializer.Deserialize<Dictionary<string, JsonElement>>(
            """{"cnp":"1960101330019","address":"Str. Marasti 5","surfaceSqm":120,"purpose":"SALE"}""");

        var redacted = CopilotEndpoints.RedactedForm(form);

        Assert.Equal("#############", redacted["cnp"]);
        Assert.Equal("Str. Marasti #", redacted["address"]);
        Assert.False(redacted.ContainsKey("surfaceSqm"));
        var message = ClaudeCopilotWriter.UserMessage(new CopilotInput("Tax certificate", redacted,
            [new CopilotPoint("MISSING_DOCUMENT", "ID_CARD")], new Dictionary<string, string> { ["ID_CARD"] = "Identity card" }));
        Assert.DoesNotContain("1960101330019", message, StringComparison.Ordinal);
        Assert.Contains("MISSING_DOCUMENT (document: Identity card)", message, StringComparison.Ordinal);
    }
}
