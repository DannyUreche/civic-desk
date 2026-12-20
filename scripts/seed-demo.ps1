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
.EXAMPLE
  .\scripts\seed-demo.ps1 -DossiersOnly
#>
[CmdletBinding()]
param(
    [string]$KeycloakUrl = 'http://localhost:8180/realms/civicdesk',
    [string]$CaseApi = 'http://localhost:8081',
    [string]$DocumentApi = 'http://localhost:8082',
    # Only for the links printed at the end (the public demo passes its own URL).
    [string]$WebUrl = 'http://localhost:5180',
    # Only the hiring dossiers (ADR 0018), e.g. on a database that already has the demo requests.
    [switch]$DossiersOnly,
    # The public demo shares its accounts: switch off Keycloak's delete-account action there (ADR 0023).
    [switch]$DisableAccountDeletion,
    # The public demo shares its accounts: switch off the actions that let one visitor change or lock them for
    # everyone else (password, one-time codes, passkeys, profile), which kc_action starts from the login page.
    [switch]$SharedDemoAccounts
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $root '.env'
$password = (Get-Content $envFile | Where-Object { $_ -match '^DEMO_USER_PASSWORD=' }) -replace '^DEMO_USER_PASSWORD=', ''
if (-not $password) { throw "DEMO_USER_PASSWORD is missing from $envFile" }

# Windows PowerShell 5.1 or PowerShell 7 on Windows; elsewhere (the public demo runs it in a Linux container)
# curl and the null device have their usual names. $IsWindows does not exist in 5.1.
$onWindows = $PSVersionTable.PSEdition -eq 'Desktop' -or $IsWindows
$curl = if ($onWindows) { 'curl.exe' } else { 'curl' }
$nullDevice = if ($onWindows) { 'NUL' } else { '/dev/null' }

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

$idCard = Join-Path $root 'services/document-service/tests/DocumentService.Api.Tests/Fixtures/fictional-id-card.png'
New-TextPdf (Join-Path $work 'act-proprietate.pdf') @('CONTRACT DE VANZARE-CUMPARARE', 'Autentificat de notar public', 'Vanzator si cumparator', 'Nr. cadastral 12345', '(document fictiv)')
New-TextPdf (Join-Path $work 'extras-cf.pdf') @('EXTRAS DE CARTE FUNCIARA PENTRU INFORMARE', 'Oficiul de Cadastru si Publicitate Imobiliara', 'Carte funciara nr. 67890', 'Nr. cadastral 12345', '(document fictiv)')
New-TextPdf (Join-Path $work 'plan-situatie.pdf') @('PLAN DE SITUATIE', 'Scara 1:500', 'Sistem de proiectie Stereo 70', '(document fictiv)')

# Uploads are limited per user and minute (document-service): wait for the next window instead of failing.
function Invoke-Upload([scriptblock]$upload) {
    for ($attempt = 1; ; $attempt++) {
        $status = & $upload
        if ($status -ne '429' -or $attempt -ge 4) { return $status }
        Write-Host 'Upload limit reached; waiting 30 seconds...'
        Start-Sleep -Seconds 30
    }
}

function Send-Document([string]$token, [string]$caseId, [string]$type, [string]$file, [string]$contentType) {
    # curl.exe ships with Windows 10+; Windows PowerShell 5.1 has no multipart support.
    $out = Invoke-Upload {
        & $curl -s -o $nullDevice -w '%{http_code}' -X POST "$DocumentApi/api/documents" -H "Authorization: Bearer $token" `
            -F "caseId=$caseId" -F "documentType=$type" -F "file=@$file;type=$contentType"
    }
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
function Get-AdminToken {
    $env = Get-Content $envFile
    $adminUser = ($env | Where-Object { $_ -match '^KEYCLOAK_ADMIN_USER=' }) -replace '^KEYCLOAK_ADMIN_USER=', ''
    $adminPassword = ($env | Where-Object { $_ -match '^KEYCLOAK_ADMIN_PASSWORD=' }) -replace '^KEYCLOAK_ADMIN_PASSWORD=', ''
    (Invoke-RestMethod -Method Post "$($KeycloakUrl -replace '/realms/.*$', '')/realms/master/protocol/openid-connect/token" `
        -Body @{ grant_type = 'password'; client_id = 'admin-cli'; username = $adminUser; password = $adminPassword }).access_token
}

# Account deletion (ADR 0023): Keycloak's delete_account action, and the delete-account role for citizens. A realm
# imported before ADR 0023 has neither; the public demo switches the action off (its accounts are shared).
function Initialize-AccountDeletion([bool]$enabled) {
    $admin = Get-AdminToken
    $api = "$($KeycloakUrl -replace '/realms/.*$', '')/admin/realms/civicdesk"
    $action = Invoke-Api Get "$api/authentication/required-actions/delete_account" $admin
    if ($action.enabled -ne $enabled) {
        Write-Host "Setting Keycloak's delete_account action to enabled=$enabled..."
        $action.enabled = $enabled
        Invoke-Api Put "$api/authentication/required-actions/delete_account" $admin $action | Out-Null
    }
    $composites = Invoke-Api Get "$api/roles/CITIZEN/composites" $admin
    if ($enabled -and -not ($composites | Where-Object { $_.name -eq 'delete-account' })) {
        Write-Host 'Letting citizens delete their own account...'
        $account = (Invoke-Api Get "$api/clients?clientId=account" $admin)[0]
        $role = Invoke-Api Get "$api/clients/$($account.id)/roles/delete-account" $admin
        Invoke-Api Post "$api/roles/CITIZEN/composites" $admin @(, $role) | Out-Null
    }
}

# Same policy as civicdesk-realm.json: registration is open, so passwords need a floor; the realm file gained it
# after the first imports, which Keycloak never repeats.
function Initialize-PasswordPolicy {
    $admin = Get-AdminToken
    $api = "$($KeycloakUrl -replace '/realms/.*$', '')/admin/realms/civicdesk"
    $realm = Invoke-Api Get $api $admin
    if (-not $realm.passwordPolicy) {
        Write-Host 'Adding the password policy to the realm...'
        Invoke-Api Put $api $admin @{ passwordPolicy = 'length(8) and maxLength(128) and notUsername and notEmail' } | Out-Null
    }
}

# Actions a signed-in user starts on their own account from the login page (kc_action=...), even with the account
# console blocked by the proxy. On shared demo accounts a visitor could change the password or require a one-time
# code and lock every other visitor out until the nightly reset.
function Disable-SelfServiceActions {
    $admin = Get-AdminToken
    $api = "$($KeycloakUrl -replace '/realms/.*$', '')/admin/realms/civicdesk"
    $selfService = @('UPDATE_PASSWORD', 'CONFIGURE_TOTP', 'UPDATE_PROFILE', 'UPDATE_EMAIL', 'webauthn-register',
        'webauthn-register-passwordless', 'CONFIGURE_RECOVERY_AUTHN_CODES', 'delete_credential')
    # From the realm's list: an action that a realm imported by another Keycloak version never registered answers
    # 404 when asked for by name, which would stop the seed. Kept in a variable so that Windows PowerShell 5.1, which
    # returns a JSON array as one object, enumerates it in the pipeline.
    $registered = Invoke-Api Get "$api/authentication/required-actions" $admin
    foreach ($action in ($registered | Where-Object { $selfService -contains $_.alias -and $_.enabled })) {
        Write-Host "Switching off Keycloak's $($action.alias) action (shared demo accounts)..."
        $action.enabled = $false
        Invoke-Api Put "$api/authentication/required-actions/$($action.alias)" $admin $action | Out-Null
    }
}

function Initialize-DemoUser([string]$username, [string]$first, [string]$last, [string]$email, [string]$role, [string]$group) {
    $admin = Get-AdminToken
    $base = $KeycloakUrl -replace '/realms/.*$', ''
    $api = "$base/admin/realms/civicdesk"

    # A role added to the realm file later (EMPLOYER) is missing from an older import too.
    $roles = Invoke-Api Get "$api/roles" $admin
    if (-not ($roles | Where-Object { $_.name -eq $role })) {
        Write-Host "Creating the realm role $role..."
        Invoke-Api Post "$api/roles" $admin @{ name = $role } | Out-Null
    }

    # Windows PowerShell 5.1 returns a JSON array as one object: read .Count on the array itself.
    $existing = Invoke-Api Get "$api/users?username=$username&exact=true" $admin
    if ($existing.Count -gt 0) { return }

    Write-Host "Creating the demo user $username..."
    $user = @{
        username = $username; firstName = $first; lastName = $last; email = $email; emailVerified = $true; enabled = $true
        credentials = @(@{ type = 'password'; value = $password; temporary = $false })
    }
    if ($group) { $user.groups = @($group) }
    Invoke-Api Post "$api/users" $admin $user | Out-Null
    $id = (Invoke-Api Get "$api/users?username=$username&exact=true" $admin)[0].id
    $roleRepresentation = Invoke-Api Get "$api/roles/$role" $admin
    Invoke-Api Post "$api/users/$id/role-mappings/realm" $admin @(, $roleRepresentation) | Out-Null
}

# A plain PNG of one colour, written by hand: System.Drawing only works on Windows.
function New-SolidPng([string]$path, [string]$color, [int]$width = 800, [int]$height = 600) {
    $rgb = [byte[]]@([Convert]::ToByte($color.Substring(1, 2), 16), [Convert]::ToByte($color.Substring(3, 2), 16),
                     [Convert]::ToByte($color.Substring(5, 2), 16))
    $row = New-Object byte[] (1 + 3 * $width)   # filter byte 0, then RGB pixels
    for ($x = 0; $x -lt $width; $x++) { [Array]::Copy($rgb, 0, $row, 1 + 3 * $x, 3) }
    $raw = New-Object System.IO.MemoryStream
    $zlib = New-Object System.IO.Compression.ZLibStream($raw, [System.IO.Compression.CompressionLevel]::Optimal)
    for ($y = 0; $y -lt $height; $y++) { $zlib.Write($row, 0, $row.Length) }
    $zlib.Dispose()

    function Get-BigEndian([uint32]$value) { $b = [BitConverter]::GetBytes($value); [Array]::Reverse($b); , $b }
    function Get-Crc32([byte[]]$bytes) {
        # Decimal on purpose: hex literals this large are negative Int32 values in PowerShell.
        [uint32]$crc = 4294967295            # 0xFFFFFFFF
        [uint32]$polynomial = 3988292384     # 0xEDB88320
        foreach ($byte in $bytes) {
            $crc = $crc -bxor $byte
            for ($k = 0; $k -lt 8; $k++) { $crc = if ($crc -band 1) { ($crc -shr 1) -bxor $polynomial } else { $crc -shr 1 } }
        }
        [uint32]($crc -bxor 4294967295)
    }
    $png = New-Object System.IO.MemoryStream
    $png.Write([byte[]](0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A), 0, 8)
    $header = (Get-BigEndian $width) + (Get-BigEndian $height) + [byte[]](8, 2, 0, 0, 0)   # 8-bit RGB
    foreach ($chunk in @(@('IHDR', [byte[]]$header), @('IDAT', $raw.ToArray()), @('IEND', [byte[]]@()))) {
        $typed = [System.Text.Encoding]::ASCII.GetBytes($chunk[0]) + $chunk[1]
        $png.Write((Get-BigEndian $chunk[1].Length), 0, 4)
        $png.Write($typed, 0, $typed.Length)
        $png.Write((Get-BigEndian (Get-Crc32 $typed)), 0, 4)
    }
    [System.IO.File]::WriteAllBytes($path, $png.ToArray())
}

# A fictional photo for public issue reports: drawn with its caption on Windows, a plain colour elsewhere.
function New-Photo([string]$path, [string]$caption, [string]$color) {
    if (-not $onWindows) { New-SolidPng $path $color; return }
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
Initialize-DemoUser 'employer.nordic' 'Radu' 'Stan' 'radu.stan@nordic-services.example.ro' 'EMPLOYER' ''
Initialize-AccountDeletion (-not $DisableAccountDeletion)
Initialize-PasswordPolicy
if ($SharedDemoAccounts) { Disable-SelfServiceActions }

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

if (-not $DossiersOnly) {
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
}

# --- Dossiers (ADR 0018): an employer's hiring files, candidates' applications checked by the agent ---

Write-Host 'Hiring dossiers...'
$employer = Get-Token 'employer.nordic'
function Day([int]$months, [int]$days = 0) { (Get-Date).AddMonths($months).AddDays($days).ToString('dd.MM.yyyy') }
function Req([string]$name, [string]$kind, [bool]$required, $maxAge = $null, [bool]$valid = $false, $maxPages = $null, [bool]$name2 = $false, $hint = $null) {
    @{ name = $name; kind = $kind; required = $required; maxAgeMonths = $maxAge; mustBeValid = $valid; maxPages = $maxPages; nameMustMatch = $name2; instructions = $hint }
}
function New-Dossier($body, [switch]$Draft) {
    $d = Invoke-Api Post "$DocumentApi/api/employer/dossiers" $employer $body
    if (-not $Draft) { Invoke-Api Post "$DocumentApi/api/employer/dossiers/$($d.id)/publish" $employer | Out-Null }
    $d
}
function Send-DossierFile([string]$token, [string]$applicationId, [string]$requirementId, [string]$file, [string]$contentType) {
    $out = Invoke-Upload {
        & $curl -s -o $nullDevice -w '%{http_code}' -X POST "$DocumentApi/api/dossier-applications/$applicationId/files" `
            -H "Authorization: Bearer $token" -F "requirementId=$requirementId" -F "file=@$file;type=$contentType"
    }
    if ($out -ne '200') { throw "Upload to application $applicationId failed (HTTP $out)" }
}
function Requirement($dossier, [string]$kind) { ($dossier.requirements | Where-Object { $_.kind -eq $kind } | Select-Object -First 1).id }

$deadline = (Get-Date).AddDays(20).ToString('yyyy-MM-dd')
$callCenter = New-Dossier @{
    organization = 'Nordic Services SRL (fictiv)'; title = 'Operator call-center cu limba engleză'; deadline = $deadline
    description = "Răspunzi clienților din Marea Britanie, prin telefon și chat. Program de luni până vineri, 8 ore, în Suceava.`nOferim formare plătită în prima lună."
    requirements = @(
        (Req 'Carte de identitate' 'ID_CARD' $true $null $true $null $true 'Față și verso, într-un singur fișier.'),
        (Req 'CV' 'CV' $true $null $false 2 $false 'PDF, cu telefon și email.'),
        (Req 'Diplomă de bacalaureat' 'DIPLOMA' $true $null $false $null $true 'Față și verso, cu notele.'),
        (Req 'Adeverință medicală' 'MEDICAL_CERTIFICATE' $true 3 $false $null $true '„Apt de muncă”, de la medicul de familie.'),
        (Req 'Cazier judiciar' 'CRIMINAL_RECORD' $true 6 $false $null $true $null),
        (Req 'Certificat de limba engleză' 'LANGUAGE_CERTIFICATE' $false $null $false $null $true 'Nivel minim B2.'),
        (Req 'Extras de cont (IBAN)' 'BANK_STATEMENT' $false $null $false $null $true 'Pentru plata salariului.')
    )
}
$hr = New-Dossier @{
    organization = 'Nordic Services SRL (fictiv)'; title = 'Specialist resurse umane'; deadline = (Get-Date).AddDays(35).ToString('yyyy-MM-dd')
    description = 'Recrutare, contracte de muncă și dosare de personal pentru 120 de angajați.'
    requirements = @(
        (Req 'Carte de identitate' 'ID_CARD' $true $null $true $null $true $null),
        (Req 'CV' 'CV' $true $null $false 3 $false $null),
        (Req 'Diplomă de licență' 'DIPLOMA' $true $null $false $null $true $null),
        (Req 'Cazier judiciar' 'CRIMINAL_RECORD' $true 6 $false $null $true $null)
    )
}
New-Dossier -Draft @{
    organization = 'Nordic Services SRL (fictiv)'; title = 'Șofer livrări (categoria B)'; deadline = $null; description = $null
    requirements = @(
        (Req 'Permis de conducere' 'DRIVING_LICENCE' $true $null $true $null $true $null),
        (Req 'Cazier judiciar' 'CRIMINAL_RECORD' $true 6 $false $null $true $null)
    )
} | Out-Null

# Fictional documents with a text layer, so the agent can read them.
New-TextPdf (Join-Path $work 'cv-ion.pdf') @('CURRICULUM VITAE', 'Ion Popescu', 'Experienta profesionala: operator vanzari, 2019-2025', 'Educatie si formare: Colegiul National Stefan cel Mare', 'Competente: engleza B2, Office', '(document fictiv)')
New-TextPdf (Join-Path $work 'diploma-ion.pdf') @('ROMANIA - MINISTERUL EDUCATIEI', 'DIPLOMA DE BACALAUREAT', 'Absolvent: Ion Popescu', '(document fictiv)')
New-TextPdf (Join-Path $work 'medical-ion-old.pdf') @('ADEVERINTA MEDICALA', 'Pacient: Ion Popescu', 'Apt de munca', "Data: $(Day -5)", '(document fictiv)')
New-TextPdf (Join-Path $work 'cv-maria.pdf') @('CURRICULUM VITAE', 'Maria Ionescu', 'Experienta profesionala: asistent HR, 2018-2026', 'Educatie si formare: Universitatea Stefan cel Mare', 'Competente: engleza C1', '(document fictiv)')
New-TextPdf (Join-Path $work 'id-maria.pdf') @('ROMANIA', 'CARTE DE IDENTITATE', 'Nume: IONESCU  Prenume: MARIA', "Valabilitate: $(Day -24) - $(Day 96)", '(document fictiv)')
New-TextPdf (Join-Path $work 'diploma-maria.pdf') @('ROMANIA - MINISTERUL EDUCATIEI', 'DIPLOMA DE BACALAUREAT', 'Absolvent: Maria Ionescu', 'Media generala 9,40', '(document fictiv)')
New-TextPdf (Join-Path $work 'diploma-licenta-maria.pdf') @('UNIVERSITATEA STEFAN CEL MARE DIN SUCEAVA', 'DIPLOMA DE LICENTA', 'Absolvent: Maria Ionescu', 'Domeniul: Psihologie', '(document fictiv)')
New-TextPdf (Join-Path $work 'medical-maria.pdf') @('ADEVERINTA MEDICALA', 'Pacient: Maria Ionescu', 'Apt de munca', "Eliberata la $(Day 0 -12)", '(document fictiv)')
New-TextPdf (Join-Path $work 'cazier-maria.pdf') @('ROMANIA - MINISTERUL AFACERILOR INTERNE', 'CERTIFICAT DE CAZIER JUDICIAR', 'Titular: Maria Ionescu', 'Nu are inscrieri in cazierul judiciar', "Eliberat la $(Day 0 -20)", '(document fictiv)')
New-TextPdf (Join-Path $work 'cambridge-maria.pdf') @('CAMBRIDGE ENGLISH', 'C1 ADVANCED', 'Candidate: Maria Ionescu', 'CEFR level C1', '(document fictiv)')

# citizen.ion: still working on it; the agent found an old medical certificate and a missing criminal record.
$app = Invoke-Api Post "$DocumentApi/api/dossier-applications" $ion @{ code = $callCenter.code }
Send-DossierFile $ion $app.id (Requirement $callCenter 'ID_CARD') $idCard 'image/png'
Send-DossierFile $ion $app.id (Requirement $callCenter 'CV') (Join-Path $work 'cv-ion.pdf') 'application/pdf'
Send-DossierFile $ion $app.id (Requirement $callCenter 'DIPLOMA') (Join-Path $work 'diploma-ion.pdf') 'application/pdf'
Send-DossierFile $ion $app.id (Requirement $callCenter 'MEDICAL_CERTIFICATE') (Join-Path $work 'medical-ion-old.pdf') 'application/pdf'
Add-Result "DOSSIER: $($callCenter.title), in progress (agent: old medical certificate, criminal record missing)" 'citizen.ion' ([pscustomobject]@{ registrationNumber = $callCenter.code; accessCode = '' })

# citizen.maria: a complete file, sent to the employer.
$app = Invoke-Api Post "$DocumentApi/api/dossier-applications" $maria @{ code = $callCenter.code }
Send-DossierFile $maria $app.id (Requirement $callCenter 'ID_CARD') (Join-Path $work 'id-maria.pdf') 'application/pdf'
Send-DossierFile $maria $app.id (Requirement $callCenter 'CV') (Join-Path $work 'cv-maria.pdf') 'application/pdf'
Send-DossierFile $maria $app.id (Requirement $callCenter 'DIPLOMA') (Join-Path $work 'diploma-maria.pdf') 'application/pdf'
Send-DossierFile $maria $app.id (Requirement $callCenter 'MEDICAL_CERTIFICATE') (Join-Path $work 'medical-maria.pdf') 'application/pdf'
Send-DossierFile $maria $app.id (Requirement $callCenter 'CRIMINAL_RECORD') (Join-Path $work 'cazier-maria.pdf') 'application/pdf'
Send-DossierFile $maria $app.id (Requirement $callCenter 'LANGUAGE_CERTIFICATE') (Join-Path $work 'cambridge-maria.pdf') 'application/pdf'
Invoke-Api Post "$DocumentApi/api/dossier-applications/$($app.id)/submit" $maria | Out-Null
Add-Result "DOSSIER: $($callCenter.title), sent complete" 'citizen.maria' ([pscustomobject]@{ registrationNumber = $callCenter.code; accessCode = '' })

# citizen.maria, second job: sent with the CV uploaded where the criminal record belongs.
$app = Invoke-Api Post "$DocumentApi/api/dossier-applications" $maria @{ code = $hr.code }
Send-DossierFile $maria $app.id (Requirement $hr 'ID_CARD') (Join-Path $work 'id-maria.pdf') 'application/pdf'
Send-DossierFile $maria $app.id (Requirement $hr 'CV') (Join-Path $work 'cv-maria.pdf') 'application/pdf'
Send-DossierFile $maria $app.id (Requirement $hr 'DIPLOMA') (Join-Path $work 'diploma-licenta-maria.pdf') 'application/pdf'
Send-DossierFile $maria $app.id (Requirement $hr 'CRIMINAL_RECORD') (Join-Path $work 'cv-maria.pdf') 'application/pdf'
Invoke-Api Post "$DocumentApi/api/dossier-applications/$($app.id)/submit" $maria | Out-Null
Add-Result "DOSSIER: $($hr.title), sent with a wrong document" 'citizen.maria' ([pscustomobject]@{ registrationNumber = $hr.code; accessCode = '' })

Remove-Item -Recurse -Force $work
Write-Host ''
Write-Host "Demo data ready. Track any request without an account at $WebUrl/track" -ForegroundColor Green
Write-Host "Jobs: $WebUrl/dossiers (employer: employer.nordic)" -ForegroundColor Green
$results | Format-Table -AutoSize
