namespace NotificationService.Api.Configuration;

/// <summary>
/// Local development only: copies KEY=VALUE lines of the git-ignored repository .env file into
/// environment variables (existing variables win), so secrets are never stored in appsettings.json.
/// </summary>
public static class DotEnv
{
    /// <summary>Walks up from the working directory to the repo root (where docker-compose.yml is).</summary>
    public static void LoadFromRepositoryRoot()
    {
        for (var dir = new DirectoryInfo(Directory.GetCurrentDirectory()); dir is not null; dir = dir.Parent)
        {
            if (File.Exists(Path.Combine(dir.FullName, "docker-compose.yml")))
            {
                Load(Path.Combine(dir.FullName, ".env"));
                return;
            }
        }
    }

    public static void Load(string path)
    {
        if (!File.Exists(path))
        {
            return;
        }

        foreach (var rawLine in File.ReadAllLines(path))
        {
            var line = rawLine.Trim();
            if (line.Length == 0 || line.StartsWith('#'))
            {
                continue;
            }

            var separator = line.IndexOf('=', StringComparison.Ordinal);
            if (separator <= 0)
            {
                continue;
            }

            var key = line[..separator].Trim();
            var value = line[(separator + 1)..].Trim();
            if (Environment.GetEnvironmentVariable(key) is null)
            {
                Environment.SetEnvironmentVariable(key, value);
            }
        }
    }
}
