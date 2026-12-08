# Sets JAVA_HOME and PATH for the CURRENT PowerShell session only (nothing global).
# Usage:  . .\scripts\set-java.ps1        (note the leading dot)
# Prefers a JDK 21; falls back to the newest JDK found (Maven compiles with --release 21 anyway).

$candidates = @()
foreach ($root in @("$env:USERPROFILE\.jdks", "C:\Program Files\Eclipse Adoptium", "C:\Program Files\Java", "C:\Program Files\Microsoft")) {
    if (Test-Path $root) {
        $candidates += Get-ChildItem $root -Directory | Where-Object { Test-Path (Join-Path $_.FullName "bin\java.exe") }
    }
}

if (-not $candidates) {
    Write-Error "No JDK found. Install one, e.g.: winget install EclipseAdoptium.Temurin.21.JDK"
    return
}

$jdk = $candidates | Where-Object { $_.Name -match '(^|[^0-9])21([^0-9]|$)' } | Select-Object -First 1
if (-not $jdk) {
    $jdk = $candidates | Sort-Object { [int]([regex]::Match($_.Name, '\d+').Value) } -Descending | Select-Object -First 1
    Write-Warning "JDK 21 not found, using $($jdk.Name). CI uses JDK 21."
}

$env:JAVA_HOME = $jdk.FullName
$env:Path = "$($jdk.FullName)\bin;" + (($env:Path -split ';' | Where-Object { $_ -notmatch '\\(jdk|java)[^;]*\\bin$' }) -join ';')
Write-Host "JAVA_HOME = $env:JAVA_HOME"
