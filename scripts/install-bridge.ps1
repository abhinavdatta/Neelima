<#
.SYNOPSIS
    One-command turnkey installer for the Neelima Browser Bridge (Windows).

.DESCRIPTION
    Builds the native messaging host, installs it to the one path the desktop
    app accepts (SEC-001: %LOCALAPPDATA%\Neelima), derives the deterministic
    extension ID from browser-extension/manifest.json, writes the native
    messaging manifest, registers it for Chrome and Edge (HKCU by default),
    enables browser_bridge_enabled in the app's settings.json when the app is
    closed, then runs smoke checks over every artifact it touched.

    Run from the repo root:
        powershell -ExecutionPolicy Bypass -File scripts\install-bridge.ps1

    Check-only mode (changes nothing):
        powershell -File scripts\install-bridge.ps1 -Doctor
    Uninstall:
        powershell -File scripts\install-bridge.ps1 -Unregister

.NOTES
    Exit codes: 0 = installed / all checks passed, 1 = something failed.
    Never downloads anything; every step is local. No elevation needed for
    the default per-user install (-AllUsers needs admin).
#>

param(
    [switch]$Doctor,        # verify only, change nothing
    [switch]$Unregister,    # remove registration (add -AllUsers for HKLM)
    [switch]$AllUsers,      # HKLM instead of HKCU (needs elevation)
    [switch]$SkipBuild,     # reuse target\release\neelima_native_host.exe
    [string]$ExtensionId = ''  # optional override; derived from manifest key by default
)

$ErrorActionPreference = 'Stop'

# UTF-8 WITHOUT BOM, identical on Windows PowerShell 5.1 and PowerShell 7.
# The native-messaging manifest and settings.json must be BOM-less UTF-8:
# Chrome's strict JSON parser and serde_json both reject BOMs.
$Utf8NoBom = [System.Text.UTF8Encoding]::new($false)

# ---------------------------------------------------------------- constants
$HostName       = 'com.neelima.browser_bridge'
$ManifestName   = "$HostName.json"
$BinaryName     = 'neelima_native_host.exe'
$AppIdentifier  = 'com.neelima.app'
$PipeName       = 'neelima-native-host'

$repoRoot       = Split-Path -Parent $PSScriptRoot
$extManifest    = Join-Path $repoRoot 'browser-extension\manifest.json'
$hostCrate      = Join-Path $repoRoot 'native-host\Cargo.toml'
$builtExe       = Join-Path $repoRoot "target\release\$BinaryName"
$installDir     = Join-Path $env:LOCALAPPDATA 'Neelima'
$installedExe   = Join-Path $installDir $BinaryName
$installedMani  = Join-Path $installDir $ManifestName
$settingsPath   = Join-Path $env:APPDATA "$AppIdentifier\settings.json"

$script:hadFailure = $false
$script:installed  = $false

function Write-Step([string]$msg)  { Write-Host "`n==> $msg" -ForegroundColor Cyan }
function Write-Ok([string]$msg)    { Write-Host "    [OK]   $msg" -ForegroundColor Green }
function Write-Warn2([string]$msg) { Write-Host "    [WARN] $msg" -ForegroundColor Yellow }
function Write-Fail([string]$msg)  { Write-Host "    [FAIL] $msg" -ForegroundColor Red; $script:hadFailure = $true }

function Get-NeelimaRunning {
    # Match neelima.exe / neelima / neelima-app.exe process names, but never
    # the native host itself (neelima_native_host.exe is spawned by browsers).
    # Filter on ProcessName (not Path): Path can be null for elevated/other
    # processes and would then silently pass the -notmatch filter.
    return $null -ne (Get-Process -ErrorAction SilentlyContinue |
        Where-Object {
            $_.ProcessName -like 'neelima*' -and
            $_.ProcessName -notlike '*native_host*' -and
            $_.ProcessName -notlike '*native-host*'
        } | Select-Object -First 1)
}

# ------------------------------------------------- deterministic extension ID
function Get-ExtensionId {
    # Chrome derives an unpacked extension's ID as: first 16 bytes of
    # SHA256(manifest "key" DER bytes), each hex NIBBLE mapped to a..p.
    # Because the manifest carries a fixed "key", the ID is stable across
    # every machine and every reload - no user input needed.
    $raw = Get-Content $extManifest -Raw | ConvertFrom-Json
    if (-not $raw.key) { throw 'browser-extension/manifest.json has no "key" field' }
    $der  = [Convert]::FromBase64String($raw.key)
    $sha  = [System.Security.Cryptography.SHA256]::Create()
    $hash = $sha.ComputeHash($der)
    $sb   = [System.Text.StringBuilder]::new()
    foreach ($b in ($hash[0..15])) {
        [void]$sb.Append([char](97 + (($b -shr 4) -band 15)))   # high nibble
        [void]$sb.Append([char](97 + ($b -band 15)))            # low nibble
    }
    return $sb.ToString()
}

# ---------------------------------------------------------------- preflight
function Test-Preflight {
    Write-Step 'Preflight'
    foreach ($f in @($extManifest, $hostCrate)) {
        if (Test-Path $f) { Write-Ok "found $(Split-Path $f -Leaf)" }
        else { Write-Fail "missing $f (run this script from the repo)"; return $false }
    }
    $cargo = Get-Command cargo -ErrorAction SilentlyContinue
    if ($cargo) { Write-Ok "cargo $($cargo.Version.ToString())" }
    elseif ($Unregister) { Write-Ok 'cargo not found - not needed for unregistering' }
    elseif ($Doctor) { Write-Warn2 'cargo not found - only needed for a fresh build' }
    elseif (-not $SkipBuild) { Write-Fail 'cargo not found on PATH - install the Rust toolchain (rustup) first'; return $false }
    else { Write-Warn2 'cargo not found, continuing because -SkipBuild was given' }

    $browsers = @()
    foreach ($b in @(
        @{ n = 'Chrome'; p = @("$env:ProgramFiles\Google\Chrome\Application\chrome.exe", "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe", "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe") },
        @{ n = 'Edge';   p = @("$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe", "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe") }
    )) {
        foreach ($p in $b.p) {
            if ($p -and (Test-Path $p)) { $browsers += $b.n; break }
        }
    }
    if ($browsers.Count -gt 0) { Write-Ok "browser(s): $($browsers -join ', ')" }
    else { Write-Warn2 'no Chrome/Edge found in standard locations - registration will still be written' }
    return $true
}

# -------------------------------------------------------------------- build
function Invoke-Build {
    Write-Step 'Building native messaging host (release)'
    if ($SkipBuild) {
        if (Test-Path $builtExe) { Write-Ok "reusing existing $builtExe"; return $true }
        Write-Fail "-SkipBuild given but $builtExe is missing"; return $false
    }
    Push-Location $repoRoot
    try {
        & cargo build --release -p neelima-native-host 2>&1 | ForEach-Object { Write-Host "    $_" -ForegroundColor DarkGray }
        if ($LASTEXITCODE -ne 0) { Write-Fail 'cargo build failed'; return $false }
    } finally { Pop-Location }
    if (-not (Test-Path $builtExe)) { Write-Fail "expected binary not produced at $builtExe"; return $false }
    Write-Ok "built $builtExe ($([math]::Round((Get-Item $builtExe).Length / 1MB, 2)) MB)"
    return $true
}

# ----------------------------------------------------------- install binary
function Install-Binary {
    Write-Step 'Installing host binary (SEC-001 accepted path)'
    if ($Doctor) {
        if (Test-Path $installedExe) { Write-Ok "$installedExe already installed" }
        else { Write-Warn2 "$installedExe not installed yet" }
        return $true
    }
    New-Item -ItemType Directory -Force -Path $installDir | Out-Null
    Copy-Item $builtExe $installedExe -Force
    # Drop any stale mutex/lock copy and keep a hash for upgrade comparisons.
    $hash = (Get-FileHash $installedExe -Algorithm SHA256).Hash.ToLowerInvariant()
    Set-Content -LiteralPath "$installedExe.sha256" -Value "$hash  $BinaryName" -Encoding ascii
    Write-Ok "copied to $installedExe"
    Write-Ok "sha256 $hash"
    return $true
}

# ------------------------------------------------- manifest + registration
function Register-Host {
    Write-Step 'Writing manifest and registering with Chrome / Edge'
    if ($Doctor) {
        foreach ($reg in @(
            "HKCU:\Software\Google\Chrome\NativeMessagingHosts\$HostName",
            "HKCU:\Software\Microsoft\Edge\NativeMessagingHosts\$HostName"
        )) {
            $v = (Get-ItemProperty -Path $reg -ErrorAction SilentlyContinue).'(default)'
            if ($v) { Write-Ok "registered: $reg -> $v" }
            else { Write-Warn2 "not registered: $reg" }
        }
        if (Test-Path $installedMani) {
            try {
                $m = Get-Content $installedMani -Raw | ConvertFrom-Json
                Write-Ok "manifest readable: $($m.allowed_origins -join ', ')"
            } catch { Write-Fail "manifest unreadable: $installedMani" }
        } else { Write-Warn2 "manifest missing: $installedMani" }
        return $true
    }

    $origin = "chrome-extension://$script:ExtensionId/"
    # Hand-built JSON: ConvertTo-Json flattens single-element arrays on PS 5.1
    # (allowed_origins would become a bare string) and Chrome requires an
    # array. Backslashes in the Windows path must be JSON-escaped (String
    # literals in PS are not backslash-escaped, so '\' is one backslash).
    $jsonPath = $installedExe.Replace('\', '\\')
    $json = @"
{
  "name": "$HostName",
  "description": "Neelima Browser Bridge Native Messaging Host",
  "path": "$jsonPath",
  "type": "stdio",
  "allowed_origins": ["$origin"]
}
"@
    [System.IO.File]::WriteAllText($installedMani, $json, $Utf8NoBom)
    Write-Ok "manifest written to $installedMani (origin: $origin)"

    $scope = if ($AllUsers) { 'HKLM' } else { 'HKCU' }
    foreach ($browser in @('Google\Chrome', 'Microsoft\Edge')) {
        $regPath = "${scope}:\Software\$browser\NativeMessagingHosts\$HostName"
        $parent  = Split-Path $regPath -Parent
        if (-not (Test-Path $parent)) { New-Item -Path $parent -ItemType Directory -Force | Out-Null }
        New-ItemProperty -Path $regPath -Name '(default)' -Value $installedMani -PropertyType String -Force | Out-Null
        Write-Ok "registered ($scope): $regPath"
    }
    if ($AllUsers) { Write-Warn2 'HKLM registration requested - this script must run elevated for it to succeed' }
    return $true
}

# ------------------------------------------------------- enable app setting
function Enable-AppSetting {
    Write-Step 'Enabling browser_bridge_enabled in the app settings'
    $appRunning = Get-NeelimaRunning
    if ($appRunning) {
        Write-Warn2 'Neelima is running - not editing settings.json (the app would overwrite it).'
        Write-Warn2 'Open Neelima -> Settings -> toggle Browser Bridge on, then restart Neelima.'
        return $true
    }
    if (-not (Test-Path $settingsPath)) {
        Write-Warn2 "no settings.json at $settingsPath (app has never run)."
        if (-not $Doctor) {
            New-Item -ItemType Directory -Force -Path (Split-Path $settingsPath -Parent) | Out-Null
            [System.IO.File]::WriteAllText($settingsPath, '{"browser_bridge_enabled": true}', $Utf8NoBom)
            Write-Ok 'created settings.json with browser_bridge_enabled = true'
        }
        return $true
    }
    # Read/write as raw UTF-8 bytes. Get-Content on PS 5.1 decodes BOM-less
    # UTF-8 with the ANSI codepage and would corrupt non-ASCII paths (e.g.
    # C:\Users\Jose\...); a byte round-trip is identical on every PS version.
    $raw = $Utf8NoBom.GetString([System.IO.File]::ReadAllBytes($settingsPath))
    if ($raw -match '"browser_bridge_enabled"\s*:\s*true') {
        Write-Ok 'browser_bridge_enabled is already true'
        return $true
    }
    if ($Doctor) { Write-Warn2 'browser_bridge_enabled is false (Doctor mode: leaving it)'; return $true }
    try { $null = $raw | ConvertFrom-Json } catch {
        Write-Warn2 'settings.json is not valid JSON - leaving it untouched (the app will back it up on next start).'
        return $true
    }
    if ($raw -match '"browser_bridge_enabled"\s*:\s*false') {
        $new = $raw -replace '("browser_bridge_enabled"\s*:\s*)false', '$1true'
    } else {
        # Key absent (older settings) - serde(default) treats it as false, so insert it.
        $new = $raw -replace '^\{', "{`n  `"browser_bridge_enabled`": true,"
    }
    [System.IO.File]::WriteAllText($settingsPath, $new, $Utf8NoBom)
    $check = $Utf8NoBom.GetString([System.IO.File]::ReadAllBytes($settingsPath))
    if ($check -match '"browser_bridge_enabled"\s*:\s*true') {
        Write-Ok "browser_bridge_enabled -> true in $settingsPath"
    } else { Write-Fail 'failed to write the enabled flag - enable it manually in app Settings' }
    return $true
}

# --------------------------------------------------------------- smoke test
function Test-Smoke {
    Write-Step 'Smoke checks'
    if ($script:ExtensionId.Length -ne 32 -or $script:ExtensionId -notmatch '^[a-p]{32}$') {
        Write-Fail "derived extension ID looks wrong: '$script:ExtensionId'"
    } else { Write-Ok "extension ID $script:ExtensionId (32 chars, a-p alphabet)" }

    if (Test-Path $installedExe) {
        # Feed EOF (empty stdin): a healthy host reads 0 bytes, sees EOF and
        # exits 0 immediately. A broken DLL/dependency shows up as a nonzero
        # exit or an immediate crash message.
        $emptyIn  = Join-Path $env:TEMP 'neelima-smoke-in.txt'
        $smokeOut = Join-Path $env:TEMP 'neelima-smoke-out.txt'
        $smokeErr = Join-Path $env:TEMP 'neelima-smoke-err.txt'
        Set-Content -LiteralPath $emptyIn -Value '' -Encoding ascii
        $p = Start-Process -FilePath $installedExe -RedirectStandardInput $emptyIn -RedirectStandardOutput $smokeOut -RedirectStandardError $smokeErr -PassThru -WindowStyle Hidden
        if (-not $p.WaitForExit(10000)) { $p.Kill(); Write-Fail 'host binary did not exit on EOF (hangs on startup)' }
        elseif ($p.ExitCode -eq 0) { Write-Ok 'host binary runs and exits cleanly on EOF' }
        else { Write-Fail "host binary exited with code $($p.ExitCode): $(Get-Content $smokeErr -Raw -ErrorAction SilentlyContinue)" }
    } else {
        Write-Warn2 'host binary not installed yet (Doctor mode before install is fine)'
    }

    if (Test-Path $installedMani) {
        try {
            $m = Get-Content $installedMani -Raw | ConvertFrom-Json
            if ($m.path -ne $installedExe) { Write-Fail "manifest path '$($m.path)' != installed binary '$installedExe'" }
            else { Write-Ok 'manifest points at the installed binary' }
            $want = "chrome-extension://$script:ExtensionId/"
            if ($m.allowed_origins -notcontains $want) { Write-Fail "manifest allowed_origins missing $want" }
            else { Write-Ok 'manifest allowlists the derived extension ID (no wildcards)' }
        } catch { Write-Fail "manifest is not valid JSON: $_" }
    }

    if (Get-NeelimaRunning) {
        try {
            $pipe = [System.IO.Directory]::GetFiles('\\.\pipe\') |
                Where-Object { $_ -eq "\\.\pipe\$PipeName" }
        } catch { $pipe = $null }  # pipe enumeration can fail on some .NET builds
        if ($pipe) { Write-Ok "app pipe \\.\pipe\$PipeName is live (full loop should work)" }
        else { Write-Warn2 'app running but pipe not bound - restart Neelima after enabling the bridge setting' }
    } else {
        Write-Warn2 'Neelima not running - start it, then use the extension popup Check connection'
    }
}

# ------------------------------------------------------------------ uninstall
function Invoke-Unregister {
    Write-Step 'Unregistering'
    $paths = @(
        "HKCU:\Software\Google\Chrome\NativeMessagingHosts\$HostName",
        "HKCU:\Software\Microsoft\Edge\NativeMessagingHosts\$HostName"
    )
    if ($AllUsers) {
        $paths += @(
            "HKLM:\Software\Google\Chrome\NativeMessagingHosts\$HostName",
            "HKLM:\Software\Microsoft\Edge\NativeMessagingHosts\$HostName"
        )
    }
    foreach ($p in $paths) {
        if (Test-Path $p) { Remove-Item $p -Force; Write-Ok "removed $p" }
    }
    if (Test-Path $installedMani) { Remove-Item $installedMani -Force; Write-Ok "removed $installedMani" }
    Write-Host 'Done. The binary, extension and app data were left untouched.'
}

# --------------------------------------------------------------------- main
if ($Unregister) { Invoke-Unregister; exit 0 }

if (-not (Test-Preflight)) { exit 1 }

if ($ExtensionId) {
    $script:ExtensionId = $ExtensionId
    Write-Host "Using provided extension ID: $script:ExtensionId" -ForegroundColor DarkGray
} else {
    try   { $script:ExtensionId = Get-ExtensionId }
    catch { Write-Fail $_.Exception.Message; exit 1 }
    Write-Host "Derived extension ID from manifest key: $script:ExtensionId" -ForegroundColor DarkGray
}

if ($Doctor) {
    Write-Host "`nDoctor mode: checking without changing anything" -ForegroundColor Magenta
    Install-Binary | Out-Null
    Register-Host  | Out-Null
    Enable-AppSetting | Out-Null
    Test-Smoke
    Write-Host "`nDoctor complete." -ForegroundColor Magenta
    exit $(if ($script:hadFailure) { 1 } else { 0 })
}

Write-Host "Neelima Browser Bridge installer (Windows)" -ForegroundColor Magenta
$ok  = Invoke-Build
if (-not $ok) { exit 1 }
$ok  = Install-Binary
if (-not $ok) { exit 1 }
$ok  = Register-Host
if (-not $ok) { exit 1 }
$ok  = Enable-AppSetting
if (-not $ok) { exit 1 }
Test-Smoke
$script:installed = $true

Write-Host "`n================ NEXT STEPS ================" -ForegroundColor Magenta
Write-Host "1. Chrome/Edge -> chrome://extensions (or edge://extensions) -> enable 'Developer mode'"
Write-Host "2. 'Load unpacked' -> select: $repoRoot\browser-extension"
Write-Host "3. If the card shows ID $script:ExtensionId you are aligned; otherwise re-run with -ExtensionId <that id>"
Write-Host "4. Start Neelima (the bridge setting was flipped on for you)"
Write-Host "5. Open the extension popup -> 'Check connection' (read-only bridge.status round trip)"
Write-Host "=============================================" -ForegroundColor Magenta
if ($script:hadFailure) { Write-Host "Finished WITH WARNINGS/FAILURES - review the log above." -ForegroundColor Yellow; exit 1 }
Write-Host 'Install complete.' -ForegroundColor Green
exit 0
