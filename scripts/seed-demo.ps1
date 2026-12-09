<#
.SYNOPSIS
  Creates demo requests in every state through the public APIs (no direct database writes), so the
  workflow, audit log, outbox, notifications, pre-check and certificates all run for real.

.DESCRIPTION
  Needs: docker compose up, case-service (:8081), document-service (:8082) and, for notifications,
  notification-service (:8083) running. Reads DEMO_USER_PASSWORD from the repository .env.
  Every run adds new requests; reset everything with `docker compose down -v`.

.EXAMPLE
  .\scripts\seed-demo.ps1
#>
[CmdletBinding()]
param(
    [string]$KeycloakUrl = 'http://localhost:8180/realms/civicdesk',
    [string]$CaseApi = 'http://localhost:8081',
    [string]$DocumentApi = 'http://localhost:8082'
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $root '.env'
$password = (Get-Content $envFile | Where-Object { $_ -match '^DEMO_USER_PASSWORD=' }) -replace '^DEMO_USER_PASSWORD=', ''
if (-not $password) { throw "DEMO_USER_PASSWORD is missing from $envFile" }

$work = Join-Path ([System.IO.Path]::GetTempPath()) "civicdesk-demo-$([guid]::NewGuid().ToString('N').Substring(0, 8))"
New-Item -ItemType Directory -Path $work | Out-Null

function Get-Token([string]$user) {
    $body = @{ grant_type = 'password'; client_id = 'civicdesk-dev-cli'; username = $user; password = $password }
    (Invoke-RestMethod -Method Post "$KeycloakUrl/protocol/openid-connect/token" -Body $body).access_token
}

function Invoke-Api([string]$method, [string]$url, [string]$token, $body = $null) {
    $params = @{ Method = $method; Uri = $url; Headers = @{ Authorization = "Bearer $token" } }
    if ($null -ne $body) {
        $params.ContentType = 'application/json; charset=utf-8'
        $params.Body = [System.Text.Encoding]::UTF8.GetBytes(($body | ConvertTo-Json -Depth 10))
    }
    Invoke-RestMethod @params
}

# A small valid PDF with a text layer, so the pre-check can read it.
function New-TextPdf([string]$path, [string[]]$lines) {
    $text = ($lines | ForEach-Object { "($($_ -replace '([()\\])', '\$1')) Tj T*" }) -join "`n"
    $stream = "BT /F1 14 Tf 16 TL 60 780 Td`n$text`nET"
    $objects = @(
        '<< /Type /Catalog /Pages 2 0 R >>',
        '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
        "<< /Length $($stream.Length) >>`nstream`n$stream`nendstream",
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
    )
    $pdf = "%PDF-1.4`n"
    $offsets = @()
    for ($i = 0; $i -lt $objects.Count; $i++) {
        $offsets += $pdf.Length
        $pdf += "$($i + 1) 0 obj`n$($objects[$i])`nendobj`n"
    }
    $xref = $pdf.Length
    $pdf += "xref`n0 $($objects.Count + 1)`n0000000000 65535 f `n"
    $offsets | ForEach-Object { $pdf += ('{0:D10} 00000 n `n' -f $_) }
    $pdf += "trailer`n<< /Size $($objects.Count + 1) /Root 1 0 R >>`nstartxref`n$xref`n%%EOF`n"
    [System.IO.File]::WriteAllBytes($path, [System.Text.Encoding]::ASCII.GetBytes($pdf))
}

$idCard = Join-Path $root 'services\document-service\tests\DocumentService.Api.Tests\Fixtures\fictional-id-card.png'
New-TextPdf (Join-Path $work 'act-proprietate.pdf') @('CONTRACT DE VANZARE-CUMPARARE', 'Autentificat de notar public', 'Vanzator si cumparator', 'Nr. cadastral 12345', '(document fictiv)')
New-TextPdf (Join-Path $work 'extras-cf.pdf') @('EXTRAS DE CARTE FUNCIARA PENTRU INFORMARE', 'Oficiul de Cadastru si Publicitate Imobiliara', 'Carte funciara nr. 67890', 'Nr. cadastral 12345', '(document fictiv)')
New-TextPdf (Join-Path $work 'plan-situatie.pdf') @('PLAN DE SITUATIE', 'Scara 1:500', 'Sistem de proiectie Stereo 70', '(document fictiv)')

function Send-Document([string]$token, [string]$caseId, [string]$type, [string]$file, [string]$contentType) {
    # curl.exe ships with Windows 10+; Windows PowerShell 5.1 has no multipart support.
    $out = & curl.exe -s -o NUL -w '%{http_code}' -X POST "$DocumentApi/api/documents" -H "Authorization: Bearer $token" `
        -F "caseId=$caseId" -F "documentType=$type" -F "file=@$file;type=$contentType"
    if ($out -ne '201') { throw "Upload of $type failed (HTTP $out)" }
}

function New-Case([string]$token, [string]$type, $form, [object[]]$documents, [switch]$Pay, [switch]$DraftOnly) {
    $case = Invoke-Api Post "$CaseApi/api/cases" $token @{ requestTypeCode = $type; formData = $form }
    foreach ($d in $documents) { Send-Document $token $case.id $d[0] $d[1] $d[2] }
    if ($DraftOnly) { return [pscustomobject]@{ id = $case.id; registrationNumber = '(draft)'; accessCode = '' } }
    if ($case.feeAmount -gt 0) { Invoke-Api Post "$CaseApi/api/cases/$($case.id)/payment" $token @{ simulateDecline = $false } | Out-Null }
    Invoke-Api Post "$CaseApi/api/cases/$($case.id)/submit" $token
}

function Invoke-BackOffice([string]$token, [string]$caseId, [string]$action, $body = $null) {
    Invoke-Api Post "$CaseApi/api/back-office/cases/$caseId/$action" $token $body | Out-Null
}

Write-Host 'Signing in the demo users...'
$ion = Get-Token 'citizen.ion'
$maria = Get-Token 'citizen.maria'
$tax = Get-Token 'clerk.taxe'
$urb = Get-Token 'clerk.urbanism'
$head = Get-Token 'head.urbanism'

$taxForm = @{ cnp = '1960101330019'; address = 'Str. Mărăști 5, Suceava'; purpose = 'BANK' }
$idDoc = , @('ID_CARD', $idCard, 'image/png')
$urbanismForm = @{
    propertyAddress = 'Str. Ștefan cel Mare 1, Suceava'; cadastralNumber = '12345'; landBookNumber = '67890'
    surfaceSqm = 450; purpose = 'BUILD'; description = 'Construire locuință P+1 cu garaj și împrejmuire.'
}
$urbanismDocs = @(
    @('ID_CARD', $idCard, 'image/png'),
    @('PROPERTY_DEED', (Join-Path $work 'act-proprietate.pdf'), 'application/pdf'),
    @('LAND_BOOK_EXTRACT', (Join-Path $work 'extras-cf.pdf'), 'application/pdf'),
    @('SITE_PLAN', (Join-Path $work 'plan-situatie.pdf'), 'application/pdf')
)

$results = @()
function Add-Result([string]$label, [string]$who, $case) {
    $script:results += [pscustomobject]@{ Scenario = $label; Citizen = $who; Number = $case.registrationNumber; AccessCode = $case.accessCode }
}

Write-Host 'Approved tax certificate (certificate issued)...'
$c = New-Case $ion 'TAX_CERTIFICATE' $taxForm $idDoc
Invoke-BackOffice $tax $c.id 'claim'
Invoke-BackOffice $tax $c.id 'decision' @{ decision = 'APPROVE'; reason = '' }
Add-Result 'APPROVED + certificate' 'citizen.ion' $c

Write-Host 'Tax certificate waiting for the citizen (NEEDS_INFO)...'
$c = New-Case $ion 'TAX_CERTIFICATE' $taxForm $idDoc
Invoke-BackOffice $tax $c.id 'claim'
Invoke-BackOffice $tax $c.id 'request-info' @{ message = 'Vă rugăm să precizați scopul exact al certificatului.' }
Add-Result 'NEEDS_INFO' 'citizen.ion' $c

Write-Host 'Draft...'
$c = New-Case $ion 'TAX_CERTIFICATE' $taxForm @() -DraftOnly
Add-Result 'DRAFT' 'citizen.ion' $c

Write-Host 'New tax certificate in the TAX queue...'
$mariaTax = @{ cnp = '2850505330011'; address = 'Bd. 1 Mai 10, Suceava'; purpose = 'NOTARY' }
$c = New-Case $maria 'TAX_CERTIFICATE' $mariaTax $idDoc
Add-Result 'IN_REVIEW (unassigned, pre-check warns: CNP/name differ)' 'citizen.maria' $c

Write-Host 'Rejected tax certificate...'
$c = New-Case $maria 'TAX_CERTIFICATE' $mariaTax $idDoc
Invoke-BackOffice $tax $c.id 'claim'
Invoke-BackOffice $tax $c.id 'decision' @{ decision = 'REJECT'; reason = 'Există obligații fiscale restante la data cererii.' }
Add-Result 'REJECTED' 'citizen.maria' $c

Write-Host 'Urbanism certificate waiting for the head of department...'
$c = New-Case $maria 'URBANISM_CERTIFICATE' $urbanismForm $urbanismDocs
Invoke-BackOffice $urb $c.id 'claim'
Invoke-BackOffice $urb $c.id 'decision' @{ decision = 'APPROVE'; reason = 'Documentație completă.' }
Add-Result 'PENDING_APPROVAL (head.urbanism)' 'citizen.maria' $c

Write-Host 'Urbanism certificate approved by the head of department...'
$c = New-Case $maria 'URBANISM_CERTIFICATE' $urbanismForm $urbanismDocs
Invoke-BackOffice $urb $c.id 'claim'
Invoke-BackOffice $urb $c.id 'decision' @{ decision = 'APPROVE'; reason = 'Documentație completă.' }
Invoke-BackOffice $head $c.id 'approval' @{ decision = 'CONFIRM'; comment = 'De acord.' }
Add-Result 'APPROVED after four-eyes check + certificate' 'citizen.maria' $c

Remove-Item -Recurse -Force $work
Write-Host ''
Write-Host 'Demo data ready. Track any request without an account at http://localhost:5180/track' -ForegroundColor Green
$results | Format-Table -AutoSize
