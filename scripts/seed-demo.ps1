<#
.SYNOPSIS
  Creates demo requests in every state through the public APIs (no direct database writes), so the
  workflow, audit log, outbox, notifications, pre-check and certificates all run for real.

.DESCRIPTION
  Needs: docker compose up, case-service (:8081), document-service (:8082) and, for notifications,
  notification-service (:8083) running. Reads DEMO_USER_PASSWORD from the repository .env, and
  KEYCLOAK_ADMIN_USER / KEYCLOAK_ADMIN_PASSWORD to create demo users that an older realm import lacks.
  Covers the three departments (TAX, URBANISM, PUBLIC_WORKS) in every state of the workflow.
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
        $params.Body = [System.Text.Encoding]::UTF8.GetBytes((ConvertTo-Json -InputObject $body -Depth 10))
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

# Users added to the realm file after the realm was first imported (Keycloak skips re-imports):
# create them through the admin API so an existing local setup needs no reset.
function Initialize-DemoUser([string]$username, [string]$first, [string]$last, [string]$email, [string]$role, [string]$group) {
    $env = Get-Content $envFile
    $adminUser = ($env | Where-Object { $_ -match '^KEYCLOAK_ADMIN_USER=' }) -replace '^KEYCLOAK_ADMIN_USER=', ''
    $adminPassword = ($env | Where-Object { $_ -match '^KEYCLOAK_ADMIN_PASSWORD=' }) -replace '^KEYCLOAK_ADMIN_PASSWORD=', ''
    $base = $KeycloakUrl -replace '/realms/.*$', ''
    $admin = (Invoke-RestMethod -Method Post "$base/realms/master/protocol/openid-connect/token" `
        -Body @{ grant_type = 'password'; client_id = 'admin-cli'; username = $adminUser; password = $adminPassword }).access_token
    $api = "$base/admin/realms/civicdesk"
    # Windows PowerShell 5.1 returns a JSON array as one object: read .Count on the array itself.
    $existing = Invoke-Api Get "$api/users?username=$username&exact=true" $admin
    if ($existing.Count -gt 0) { return }

    Write-Host "Creating the demo user $username..."
    Invoke-Api Post "$api/users" $admin @{
        username = $username; firstName = $first; lastName = $last; email = $email; emailVerified = $true; enabled = $true
        credentials = @(@{ type = 'password'; value = $password; temporary = $false }); groups = @($group)
    } | Out-Null
    $id = (Invoke-Api Get "$api/users?username=$username&exact=true" $admin)[0].id
    $roleRepresentation = Invoke-Api Get "$api/roles/$role" $admin
    Invoke-Api Post "$api/users/$id/role-mappings/realm" $admin @(, $roleRepresentation) | Out-Null
}

# A fictional photo for public issue reports (PNG drawn with System.Drawing).
function New-Photo([string]$path, [string]$caption, [string]$color) {
    Add-Type -AssemblyName System.Drawing
    $bitmap = New-Object System.Drawing.Bitmap 800, 600
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    $graphics.Clear([System.Drawing.ColorTranslator]::FromHtml($color))
    $font = New-Object System.Drawing.Font 'Arial', 28
    $graphics.DrawString($caption, $font, [System.Drawing.Brushes]::White, 40, 260)
    $graphics.DrawString('(fotografie fictivă)', (New-Object System.Drawing.Font 'Arial', 16), [System.Drawing.Brushes]::White, 40, 320)
    $bitmap.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
    $graphics.Dispose(); $bitmap.Dispose()
}

Initialize-DemoUser 'clerk.lucrari' 'Andrei' 'Munteanu' 'andrei.munteanu@primaria.example.ro' 'CLERK' '/departments/PUBLIC_WORKS'

Write-Host 'Signing in the demo users...'
$ion = Get-Token 'citizen.ion'
$maria = Get-Token 'citizen.maria'
$tax = Get-Token 'clerk.taxe'
$urb = Get-Token 'clerk.urbanism'
$head = Get-Token 'head.urbanism'
$works = Get-Token 'clerk.lucrari'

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

# --- More of every department, so each work list, filter and page has content ---

Write-Host 'Tax certificate claimed by the clerk (in progress)...'
$c = New-Case $ion 'TAX_CERTIFICATE' @{ cnp = '1960101330019'; address = 'Str. Mărăști 5, Suceava'; purpose = 'TENDER' } $idDoc
Invoke-BackOffice $tax $c.id 'claim'
Add-Result 'TAX: IN_REVIEW, claimed by clerk.taxe' 'citizen.ion' $c

Write-Host 'Tax certificate answered by the citizen after a request for information...'
$c = New-Case $ion 'TAX_CERTIFICATE' @{ cnp = '1960101330019'; address = 'Str. Mărăști 5, Suceava'; purpose = 'OTHER'; purposeDetails = 'Dosar de bursă' } $idDoc
Invoke-BackOffice $tax $c.id 'claim'
Invoke-BackOffice $tax $c.id 'request-info' @{ message = 'Pentru ce instituție este necesar certificatul?' }
Invoke-Api Post "$CaseApi/api/cases/$($c.id)/info-response" $ion @{ message = 'Pentru Universitatea Ștefan cel Mare, dosarul de bursă.' } | Out-Null
Add-Result 'TAX: back to the clerk after the citizen answered' 'citizen.ion' $c

Write-Host 'Urbanism certificates in every step...'
$ionUrbanism = @{
    propertyAddress = 'Str. Universității 13, Suceava'; cadastralNumber = '54321'; landBookNumber = '98765'
    surfaceSqm = 820; purpose = 'SALE'; description = 'Informare privind regimul juridic al terenului înainte de vânzare.'
}
$c = New-Case $ion 'URBANISM_CERTIFICATE' $ionUrbanism $urbanismDocs
Add-Result 'URBANISM: IN_REVIEW, unassigned' 'citizen.ion' $c

$demolish = $urbanismForm.Clone(); $demolish.purpose = 'DEMOLISH'; $demolish.description = 'Desființare anexă gospodărească din lemn.'
$c = New-Case $maria 'URBANISM_CERTIFICATE' $demolish $urbanismDocs
Invoke-BackOffice $urb $c.id 'claim'
Add-Result 'URBANISM: IN_REVIEW, claimed by clerk.urbanism' 'citizen.maria' $c

$c = New-Case $ion 'URBANISM_CERTIFICATE' $ionUrbanism $urbanismDocs
Invoke-BackOffice $urb $c.id 'claim'
Invoke-BackOffice $urb $c.id 'request-info' @{ message = 'Vă rugăm să încărcați un extras de carte funciară mai recent de 30 de zile.' }
Add-Result 'URBANISM: NEEDS_INFO' 'citizen.ion' $c

$c = New-Case $maria 'URBANISM_CERTIFICATE' $urbanismForm $urbanismDocs
Invoke-BackOffice $urb $c.id 'claim'
Invoke-BackOffice $urb $c.id 'decision' @{ decision = 'APPROVE'; reason = 'Documentație completă.' }
Invoke-BackOffice $head $c.id 'approval' @{ decision = 'RETURN'; comment = 'Verificați încadrarea în PUZ-ul zonei centrale.' }
Add-Result 'URBANISM: returned by the head, back with the clerk' 'citizen.maria' $c

$info = $ionUrbanism.Clone(); $info.purpose = 'INFO'; $info.description = 'Informare privind posibilitatea extinderii locuinței.'
$c = New-Case $ion 'URBANISM_CERTIFICATE' $info $urbanismDocs
Invoke-BackOffice $urb $c.id 'claim'
Invoke-BackOffice $urb $c.id 'decision' @{ decision = 'REJECT'; reason = 'Terenul se află în zona de protecție a monumentului istoric.' }
Invoke-BackOffice $head $c.id 'approval' @{ decision = 'CONFIRM'; comment = 'De acord cu respingerea.' }
Add-Result 'URBANISM: REJECTED after the four-eyes check' 'citizen.ion' $c

Write-Host 'Public issue reports...'
$photos = @{}
foreach ($p in @(@('POTHOLE', 'Groapă în carosabil', '#5b5b5b'), @('LIGHTING', 'Stâlp de iluminat stins', '#1d2b4f'),
                 @('GARBAGE', 'Container de gunoi plin', '#4f3b1d'), @('GREEN', 'Copac căzut în parc', '#2f5b2a'),
                 @('OTHER', 'Mobilier urban deteriorat', '#5b2a2a'))) {
    $file = Join-Path $work "sesizare-$($p[0].ToLower()).png"
    New-Photo $file $p[1] $p[2]
    $photos[$p[0]] = , @('PHOTO', $file, 'image/png')
}
function New-Report($token, [string]$category, [double]$lat, [double]$lng, [string]$address, [string]$description) {
    New-Case $token 'PUBLIC_ISSUE_REPORT' @{
        category = $category; location = @{ lat = $lat; lng = $lng }; address = $address; description = $description
    } $photos[$category]
}

$c = New-Report $ion 'POTHOLE' 47.6514 26.2556 'Str. Ana Ipătescu, în dreptul nr. 12' 'Groapă adâncă pe banda din dreapta, periculoasă pentru bicicliști.'
Add-Result 'PUBLIC_WORKS: new report, unassigned' 'citizen.ion' $c

$c = New-Report $maria 'LIGHTING' 47.6435 26.2493 'Parcul Șipote, aleea principală' 'Trei stâlpi de iluminat nu mai funcționează de o săptămână.'
Add-Result 'PUBLIC_WORKS: new report, unassigned' 'citizen.maria' $c

$c = New-Report $maria 'GARBAGE' 47.6602 26.2721 'Str. Mihai Viteazu, lângă blocul 7' 'Containerele de gunoi nu au fost golite de zece zile.'
Invoke-BackOffice $works $c.id 'claim'
Add-Result 'PUBLIC_WORKS: claimed by clerk.lucrari' 'citizen.maria' $c

$c = New-Report $ion 'GREEN' 47.6380 26.2420 'Parcul Central' 'Un copac a căzut peste alee după furtună și blochează trecerea.'
Invoke-BackOffice $works $c.id 'claim'
Invoke-BackOffice $works $c.id 'request-info' @{ message = 'Puteți preciza intrarea în parc cea mai apropiată?' }
Add-Result 'PUBLIC_WORKS: NEEDS_INFO' 'citizen.ion' $c

$c = New-Report $maria 'POTHOLE' 47.6550 26.2600 'Bd. George Enescu, stația de autobuz' 'Groapă mare în stația de autobuz, se adună apa când plouă.'
Invoke-BackOffice $works $c.id 'claim'
Invoke-BackOffice $works $c.id 'decision' @{ decision = 'APPROVE'; reason = 'Echipa de intervenție a reparat carosabilul.' }
Add-Result 'PUBLIC_WORKS: resolved (APPROVED)' 'citizen.maria' $c

$c = New-Report $ion 'OTHER' 47.6470 26.2580 'Str. Curtea Domnească' 'Bănci rupte în zona pietonală, vopseaua s-a decojit.'
Invoke-BackOffice $works $c.id 'claim'
Invoke-BackOffice $works $c.id 'decision' @{ decision = 'REJECT'; reason = 'Zona aparține unui operator privat; sesizarea a fost transmisă acestuia.' }
Add-Result 'PUBLIC_WORKS: REJECTED (not the city hall''s)' 'citizen.ion' $c

Remove-Item -Recurse -Force $work
Write-Host ''
Write-Host 'Demo data ready. Track any request without an account at http://localhost:5180/track' -ForegroundColor Green
$results | Format-Table -AutoSize
