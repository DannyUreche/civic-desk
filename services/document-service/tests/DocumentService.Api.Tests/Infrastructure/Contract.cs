using System.Text.Json;

namespace DocumentService.Api.Tests.Infrastructure;

/// <summary>
/// A contract between two services, read from the repository's <c>contracts</c> folder (ADR 0022).
/// The consumer test serves its example responses; the provider test replays its requests.
/// </summary>
public sealed record Contract(string Consumer, string Provider, IReadOnlyList<Interaction> Interactions)
{
    private static readonly JsonSerializerOptions Options = new(JsonSerializerDefaults.Web);

    public static Contract Load(string fileName)
    {
        for (var dir = new DirectoryInfo(AppContext.BaseDirectory); dir is not null; dir = dir.Parent)
        {
            var file = Path.Combine(dir.FullName, "contracts", fileName);
            if (File.Exists(file))
            {
                return JsonSerializer.Deserialize<Contract>(File.ReadAllText(file), Options)!;
            }
        }

        throw new FileNotFoundException($"No contracts/{fileName} above {AppContext.BaseDirectory}");
    }

    public Interaction this[string id] =>
        Interactions.SingleOrDefault(i => i.Id == id) ?? throw new ArgumentException($"No interaction {id} in the contract");

    /// <summary>Replaces <c>{name}</c> placeholders with the values a provider state created.</summary>
    public static string Fill(string text, IReadOnlyDictionary<string, string> values) =>
        values.Aggregate(text, (result, value) => result.Replace($"{{{value.Key}}}", value.Value, StringComparison.Ordinal));

    /// <summary>
    /// Differences between an example body and an actual one: every field of the example must be present
    /// with the same JSON type; array elements must all match the first example element. Extra fields are fine.
    /// </summary>
    public static IReadOnlyList<string> Mismatches(JsonElement example, JsonElement actual)
    {
        var found = new List<string>();
        Compare("$", example, actual, found);
        return found;
    }

    private static void Compare(string path, JsonElement example, JsonElement actual, List<string> found)
    {
        if (Kind(example) != Kind(actual))
        {
            found.Add($"{path} should be {Kind(example)} but is {Kind(actual)}");
            return;
        }

        if (example.ValueKind == JsonValueKind.Object)
        {
            foreach (var field in example.EnumerateObject())
            {
                if (actual.TryGetProperty(field.Name, out var value))
                {
                    Compare($"{path}.{field.Name}", field.Value, value, found);
                }
                else
                {
                    found.Add($"{path}.{field.Name} is missing");
                }
            }
        }
        else if (example.ValueKind == JsonValueKind.Array && example.GetArrayLength() > 0)
        {
            if (actual.GetArrayLength() == 0)
            {
                found.Add($"{path} is empty");
            }

            var i = 0;
            foreach (var element in actual.EnumerateArray())
            {
                Compare($"{path}[{i++}]", example[0], element, found);
            }
        }
    }

    private static string Kind(JsonElement element) => element.ValueKind switch
    {
        JsonValueKind.True or JsonValueKind.False => "boolean",
        var kind => kind.ToString().ToLowerInvariant(),
    };
}

public sealed record Interaction(string Id, string Description, string State, ContractRequest Request, ContractResponse Response);

public sealed record ContractRequest(string Method, string Path, string? User, JsonElement? Body);

public sealed record ContractResponse(int Status, JsonElement? Body);
