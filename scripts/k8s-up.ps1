<#
.SYNOPSIS
  Runs CivicDesk on a local Kubernetes cluster (k3d): builds the images, imports them into the cluster
  and deploys them with Terraform + Helm (ADR 0016).

.DESCRIPTION
  Needs Docker, k3d, kubectl, Helm and Terraform (winget install k3d.k3d Helm.Helm Hashicorp.Terraform).
  The infrastructure (PostgreSQL, RabbitMQ, MinIO, Keycloak, Mailpit) keeps running in docker compose:
  start it first with `docker compose up -d`. Credentials are read from the repository .env and passed
  to Terraform as TF_VAR_* variables, so they are never written to a file in the repository.

  Web app: http://civicdesk.localhost:8090 (the Keycloak client must allow this redirect URI; the
  realm file does, an older imported realm may not).

.EXAMPLE
  .\scripts\k8s-up.ps1
  .\scripts\k8s-up.ps1 -Tracing          # export spans to Jaeger (docker compose --profile observability up -d jaeger)
  .\scripts\k8s-up.ps1 -SkipBuild -Tag 1a2b3c4
#>
[CmdletBinding()]
param(
    # Image tag; by default the current commit (plus a time stamp when there are uncommitted changes).
    [string]$Tag,
    [switch]$SkipBuild,
    [switch]$Tracing
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$cluster = 'civicdesk'

# Tools installed with winget are found even in a shell opened before the installation.
$env:Path = "$env:Path;$env:LOCALAPPDATA\Microsoft\WinGet\Links"
foreach ($tool in 'docker', 'k3d', 'kubectl', 'helm', 'terraform') {
    if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) { throw "$tool is not installed (see the help of this script)." }
}

# Runs a native tool and fails on its exit code. Windows PowerShell 5.1 turns anything a tool writes to
# stderr (k3d and docker log progress there) into an error when output is redirected: print it instead.
function Invoke-Native([string]$what, [scriptblock]$command) {
    $ErrorActionPreference = 'Continue'
    & $command 2>&1 | ForEach-Object { "$_" }
    if ($LASTEXITCODE -ne 0) { throw "$what failed (exit code $LASTEXITCODE)." }
}

# --- Infrastructure in docker compose ---
$running = docker compose -f "$root\docker-compose.yml" ps --services --status running
foreach ($service in 'postgres', 'rabbitmq', 'minio', 'keycloak', 'mailpit') {
    if ($running -notcontains $service) { throw "docker compose service '$service' is not running: start it with 'docker compose up -d'." }
}

# --- Cluster ---
$clusters = @(k3d cluster list -o json | ConvertFrom-Json | ForEach-Object { $_.name })
if ($clusters -notcontains $cluster) {
    Write-Host "Creating the k3d cluster '$cluster'..."
    Invoke-Native 'k3d cluster create' { k3d cluster create --config "$root\infra\k3d\cluster.yaml" }
}

# --- Images ---
if (-not $Tag) {
    $Tag = (git -C $root rev-parse --short HEAD).Trim()
    if (git -C $root status --porcelain) { $Tag = "$Tag-dirty-$(Get-Date -Format 'MMddHHmmss')" }
}
$images = [ordered]@{
    # name = (context, Dockerfile); the .NET images build from the repository root (shared .editorconfig).
    'case-service'         = @("$root\services\case-service", "$root\services\case-service\Dockerfile")
    'document-service'     = @($root, "$root\services\document-service\Dockerfile")
    'notification-service' = @($root, "$root\services\notification-service\Dockerfile")
    'frontend'             = @("$root\frontend", "$root\frontend\Dockerfile")
}
if (-not $SkipBuild) {
    foreach ($name in $images.Keys) {
        Write-Host "Building civicdesk/${name}:$Tag..."
        Invoke-Native "docker build $name" { docker build -q -t "civicdesk/${name}:$Tag" -f $images[$name][1] $images[$name][0] | Out-Null }
    }
}
Write-Host 'Importing the images into the cluster...'
Invoke-Native 'k3d image import' { k3d image import -c $cluster ($images.Keys | ForEach-Object { "civicdesk/${_}:$Tag" }) }

# --- Credentials from .env, as Terraform variables (environment only) ---
$dotenv = @{}
Get-Content "$root\.env" | Where-Object { $_ -match '^\s*[A-Z0-9_]+=' } | ForEach-Object {
    $key, $value = $_ -split '=', 2
    $dotenv[$key.Trim()] = $value.Trim()
}
$variables = @{
    case_db_password         = 'CASE_DB_PASSWORD'
    document_db_password     = 'DOCUMENT_DB_PASSWORD'
    notification_db_password = 'NOTIFICATION_DB_PASSWORD'
    rabbitmq_user            = 'RABBITMQ_USER'
    rabbitmq_password        = 'RABBITMQ_PASSWORD'
    minio_root_user          = 'MINIO_ROOT_USER'
    minio_root_password      = 'MINIO_ROOT_PASSWORD'
    precheck_hash_key        = 'PRECHECK_HASH_KEY'
    anthropic_api_key        = 'ANTHROPIC_API_KEY'
}
foreach ($variable in $variables.Keys) {
    $value = $dotenv[$variables[$variable]]
    if ($null -eq $value -and $variable -ne 'anthropic_api_key') { throw "$($variables[$variable]) is missing from .env" }
    Set-Item "env:TF_VAR_$variable" ([string]$value)
}

# --- Deploy ---
$terraform = "$root\infra\terraform"
Invoke-Native 'terraform init' { terraform "-chdir=$terraform" init -input=false -upgrade=false | Out-Null }
Write-Host "Deploying image tag $Tag (this waits until every pod is ready)..."
Invoke-Native 'terraform apply' {
    terraform "-chdir=$terraform" apply -input=false -auto-approve `
        -var "image_tag=$Tag" -var "tracing_enabled=$($Tracing.IsPresent.ToString().ToLower())"
}

Write-Host ''
Write-Host 'CivicDesk is running on Kubernetes:'
Write-Host '  Web app        http://civicdesk.localhost:8090'
Write-Host '  Pods           kubectl -n civicdesk get pods'
Write-Host '  Demo data      .\scripts\seed-demo.ps1 -CaseApi http://case.civicdesk.localhost:8090 -DocumentApi http://documents.civicdesk.localhost:8090'
Write-Host '                 (browsers and curl resolve *.localhost; Windows PowerShell needs this line in'
Write-Host '                 C:\Windows\System32\drivers\etc\hosts: 127.0.0.1 case.civicdesk.localhost documents.civicdesk.localhost)'
Write-Host '  Remove         .\scripts\k8s-down.ps1'
