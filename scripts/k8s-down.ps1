<#
.SYNOPSIS
  Removes the local Kubernetes deployment of CivicDesk (ADR 0016): deletes the k3d cluster and the
  local Terraform state that described it. The docker compose infrastructure and its data are kept.

.EXAMPLE
  .\scripts\k8s-down.ps1
#>
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$env:Path = "$env:Path;$env:LOCALAPPDATA\Microsoft\WinGet\Links"

# k3d logs progress to stderr: print it instead of letting Windows PowerShell treat it as an error.
$ErrorActionPreference = 'Continue'
k3d cluster delete civicdesk 2>&1 | ForEach-Object { "$_" }
$ErrorActionPreference = 'Stop'
if ($LASTEXITCODE -ne 0) { throw "k3d cluster delete failed (exit code $LASTEXITCODE)." }

# The state only described the deleted cluster (and holds secret values): remove it.
Get-ChildItem "$root\infra\terraform" -Filter 'terraform.tfstate*' | Remove-Item -Force
Write-Host 'Cluster and Terraform state removed. docker compose keeps running.'
