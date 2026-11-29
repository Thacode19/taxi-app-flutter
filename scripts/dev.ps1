# Zizzr development script v3
param(
    [ValidateSet('passenger', 'driver', 'both', 'ports')]
    [string]$Target = 'both',
    [string]$PassengerAddress,
    [string]$DriverAddress
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $root
$adb = Join-Path $env:LOCALAPPDATA 'Android\Sdk\platform-tools\adb.exe'
if (-not (Test-Path $adb)) { throw 'ADB niet gevonden. Controleer Android SDK.' }
if (-not (Test-Path 'pubspec.yaml')) { throw 'Bewaar dit script in de scripts-map van het Flutter-project.' }

& $adb start-server | Out-Null
foreach ($line in (& $adb devices -l)) {
    if ($line -match '^(\S+)\s+offline\b') {
        $serial = $Matches[1]
        Write-Host "Offline sessie: $serial" -ForegroundColor Yellow
        if ($serial -match ':\d+$|\._adb-tls-connect\._tcp$') {
            & $adb disconnect $serial | Out-Null
        }
    }
}
foreach ($address in @($PassengerAddress, $DriverAddress)) {
    if ($address) { & $adb connect $address }
}

function Find-Phone([string]$Model) {
    $found = @(& $adb devices -l | Where-Object {
        $_ -match '^\S+\s+device\s' -and $_ -match "\bmodel:$Model\b"
    } | ForEach-Object { ($_ -split '\s+')[0] })
    if ($found.Count -gt 1) { throw "Meerdere verbindingen voor $Model. Verbreek de dubbele verbinding." }
    if ($found.Count -eq 1) { return $found[0] }
    return $null
}

function Set-AdbPorts([string]$DeviceId, [string]$Label) {
    if (-not $DeviceId) {
        Write-Host "[$Label] Niet verbonden. Controleer Wireless Debugging." -ForegroundColor Red
        return $false
    }
    foreach ($port in @(9099, 8085, 3000)) {
        & $adb -s $DeviceId reverse "tcp:$port" "tcp:$port" | Out-Null
        if ($LASTEXITCODE -ne 0) {
            Write-Host "[$Label] Poort $port mislukt." -ForegroundColor Red
            return $false
        }
    }
    Write-Host "[$Label] Alle poorten gereed." -ForegroundColor Green
    return $true
}

$passenger = Find-Phone 'SM_A715F'
$driver = Find-Phone 'SM_A175F'
$ready = @{}
if ($Target -in @('passenger','both','ports')) {
    if (Set-AdbPorts $passenger 'Passenger A71') { $ready['passenger'] = $passenger }
}
if ($Target -in @('driver','both','ports')) {
    if (Set-AdbPorts $driver 'Driver A17') { $ready['driver'] = $driver }
}
if ($ready.Count -eq 0) { throw 'Geen geschikte telefoon verbonden.' }
if ($Target -eq 'ports') { return }
if ($Target -eq 'both' -and $ready.Count -ne 2) { throw 'Voor both moeten beide telefoons verbonden zijn.' }

foreach ($port in @(9099,8085)) {
    if (-not (Test-NetConnection 127.0.0.1 -Port $port -InformationLevel Quiet -WarningAction SilentlyContinue)) {
        throw "Firebase Emulator niet bereikbaar op poort $port. Start de emulators eerst."
    }
}
try {
    $health = Invoke-RestMethod 'http://127.0.0.1:3000/health' -TimeoutSec 5
    if ($health.status -ne 'ok' -or $health.service -ne 'zizzr-api') { throw 'Onverwacht health-antwoord.' }
} catch { throw "Zizzr API niet gereed: $_" }

$flutterArgs = @('--flavor=emulator', '--dart-define=USE_FIREBASE_EMULATORS=true', '--dart-define=ZIZZR_API_URL=http://127.0.0.1:3000')
if ($Target -eq 'both') {
    Write-Host 'Zizzr APK eenmalig bouwen...' -ForegroundColor Cyan
    flutter build apk --debug @flutterArgs
    if ($LASTEXITCODE -ne 0) { throw 'APK-build mislukt.' }
    $apk = Join-Path $root 'build\app\outputs\flutter-apk\app-emulator-debug.apk'
    if (-not (Test-Path -LiteralPath $apk -PathType Leaf)) { throw 'APK niet gevonden.' }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $archive = [System.IO.Compression.ZipFile]::OpenRead($apk)
    try {
        if (-not $archive.GetEntry('AndroidManifest.xml')) { throw 'APK bevat geen AndroidManifest.xml.' }
    } finally { $archive.Dispose() }
    Write-Host 'APK gebouwd en manifest aanwezig.' -ForegroundColor Green
    foreach ($role in @('passenger','driver')) {
        $id = $ready[$role].Replace("'", "''")
        $safeApk = $apk.Replace("'", "''")
        $command = "`$Host.UI.RawUI.WindowTitle = 'Zizzr - $role'; flutter run -d '$id' $($flutterArgs -join ' ') --use-application-binary='$safeApk'"
        $encoded = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($command))
        Start-Process powershell.exe -WorkingDirectory $root -ArgumentList @('-NoExit','-EncodedCommand',$encoded)
    }
} else {
    flutter run -d $ready[$Target] @flutterArgs
    if ($LASTEXITCODE -ne 0) { throw 'Flutter run mislukt.' }
}
