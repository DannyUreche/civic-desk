using System.Globalization;
using System.Text;
using DocumentService.Api.Cases;

namespace DocumentService.Api.Assistant;

/// <summary>A visitor's question about the public services (ADR 0020).</summary>
public sealed record AssistantQuestion(string? Question, string? Language);

/// <summary>
/// The assistant's reply. <see cref="Answer"/> is prose from the model, or null when the keyword rules answered
/// (the web app then words the reply itself). <see cref="Services"/> are catalog codes, best match first.
/// </summary>
public sealed record AssistantReply(string? Answer, IReadOnlyList<string> Services, string Source)
{
    public const string ModelSource = "MODEL";
    public const string RulesSource = "RULES";
}

public interface ICitizenAssistant
{
    /// <param name="language">"ro" or "en": the language of the answer.</param>
    Task<AssistantReply> AnswerAsync(string question, string language, IReadOnlyList<CatalogService> catalog, CancellationToken ct);
}

/// <summary>
/// Matches the question's words with each service's name, description and document labels, in both languages,
/// ignoring diacritics and word endings. Used without an API key, and whenever the model is unavailable.
/// </summary>
public sealed class KeywordAssistant : ICitizenAssistant
{
    public const int MaxSuggestions = 3;

    private static readonly HashSet<string> StopWords =
    [
        "pentru", "care", "este", "sunt", "unde", "cum", "cand", "vreau", "doresc", "trebui", "trebuie", "ce", "imi",
        "meu", "mea", "din", "sau", "la", "de", "si", "cu", "un", "o", "pe", "in", "nevoi", "nevoie", "pot", "poate",
        "the", "and", "for", "what", "how", "when", "where", "need", "want", "with", "can", "get", "my", "do", "does",
    ];

    public Task<AssistantReply> AnswerAsync(
        string question, string language, IReadOnlyList<CatalogService> catalog, CancellationToken ct)
    {
        var asked = Stems(question).ToHashSet();
        var ranked = catalog
            .Select(service => (service.Code, Score: Score(asked, service)))
            .Where(x => x.Score > 0)
            .OrderByDescending(x => x.Score)
            .ThenBy(x => x.Code, StringComparer.Ordinal)
            .Take(MaxSuggestions)
            .Select(x => x.Code)
            .ToList();
        return Task.FromResult(new AssistantReply(null, ranked, AssistantReply.RulesSource));
    }

    /// <summary>A word in the name counts twice: "certificat de urbanism" beats a passing mention.</summary>
    private static int Score(HashSet<string> asked, CatalogService service)
    {
        var name = Stems($"{service.Name.Ro} {service.Name.En}").ToHashSet();
        var rest = Stems(string.Join(' ',
            service.Description?.Ro, service.Description?.En,
            string.Join(' ', service.RequiredDocuments.Select(d => $"{d.Label.Ro} {d.Label.En}")))).ToHashSet();
        return asked.Sum(word => name.Contains(word) ? 2 : rest.Contains(word) ? 1 : 0);
    }

    /// <summary>Lower case, no diacritics, trailing vowels dropped, at most 5 letters: "taxă" and "taxe" meet.</summary>
    internal static IEnumerable<string> Stems(string text)
    {
        var plain = new StringBuilder(text.Length);
        foreach (var c in text.Normalize(NormalizationForm.FormD))
        {
            if (CharUnicodeInfo.GetUnicodeCategory(c) != UnicodeCategory.NonSpacingMark)
            {
                plain.Append(char.IsLetterOrDigit(c) ? char.ToLowerInvariant(c) : ' ');
            }
        }

        foreach (var word in plain.ToString().Split(' ', StringSplitOptions.RemoveEmptyEntries))
        {
            if (StopWords.Contains(word))
            {
                continue;
            }

            // Romanian vowel alternations: groapă/gropi, seară/seri.
            var stem = word.Replace("oa", "o", StringComparison.Ordinal).Replace("ea", "e", StringComparison.Ordinal)
                .TrimEnd('a', 'e', 'i', 'o', 'u');
            if (stem.Length >= 3)
            {
                yield return stem.Length > 5 ? stem[..5] : stem;
            }
        }
    }
}
