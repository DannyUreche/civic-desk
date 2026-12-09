namespace DocumentService.Api.Tests.Infrastructure;

/// <summary>
/// For tests of native code bundled for Windows only (the Tesseract NuGet ships Windows binaries; Linux
/// containers install the library from the distribution, phase 7).
/// </summary>
[AttributeUsage(AttributeTargets.Method)]
public sealed class WindowsOnlyFactAttribute : FactAttribute
{
    public WindowsOnlyFactAttribute()
    {
        if (!OperatingSystem.IsWindows())
        {
            Skip = "Tesseract native binaries are bundled for Windows only";
        }
    }
}
