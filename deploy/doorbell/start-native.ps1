<#
.SYNOPSIS
  Starts the native Windows Eufy C31 (T8223) local bridge (eufy-security-ws + go2rtc)
  bound strictly to 127.0.0.1 (no Docker required).
#>
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'

$DeployDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$NativeDir = Join-Path $DeployDir 'native'
$DataDir = Join-Path $NativeDir 'data'
$EnvFile = Join-Path $DeployDir '.env'
$Go2RtcExe = Join-Path $NativeDir 'bin\go2rtc.exe'
$Go2RtcConfig = Join-Path $DeployDir 'go2rtc.native.yaml'
$EufyCli = Join-Path $NativeDir 'node_modules\.bin\eufy-security-server.cmd'

function Read-DotEnvFile {
  param([string]$Path)
  $values = @{}
  if (-not (Test-Path -LiteralPath $Path)) {
    return $values
  }
  foreach ($line in Get-Content -LiteralPath $Path) {
    $trimmed = $line.Trim()
    if (-not $trimmed -or $trimmed.StartsWith('#')) { continue }
    $idx = $trimmed.IndexOf('=')
    if ($idx -lt 1) { continue }
    $key = $trimmed.Substring(0, $idx).Trim()
    $val = $trimmed.Substring($idx + 1).Trim()
    if (($val.StartsWith('"') -and $val.EndsWith('"')) -or ($val.StartsWith("'") -and $val.EndsWith("'"))) {
      $val = $val.Substring(1, $val.Length - 2)
    }
    $values[$key] = $val
  }
  return $values
}

if (-not (Test-Path -LiteralPath $EnvFile)) {
  Write-Host ''
  Write-Host 'Missing deploy\doorbell\.env.' -ForegroundColor Yellow
  Write-Host '1. Copy deploy\doorbell\.env.example to deploy\doorbell\.env'
  Write-Host '2. Fill in EUFY_USERNAME, EUFY_PASSWORD, EUFY_COUNTRY, and NEXUS_EUFY_DEVICE_SERIAL'
  Write-Host '   using a dedicated shared Eufy account (view-only access to the C31 doorbell).'
  Write-Host '3. Re-run .\deploy\doorbell\start-native.ps1'
  exit 1
}

$envMap = Read-DotEnvFile -Path $EnvFile
$requiredKeys = @('EUFY_USERNAME', 'EUFY_PASSWORD', 'EUFY_COUNTRY', 'NEXUS_EUFY_DEVICE_SERIAL')
$missing = @()
foreach ($k in $requiredKeys) {
  $v = $envMap[$k]
  if ([string]::IsNullOrWhiteSpace($v) -or $v -match '^<.*>$' -or $v -match 'XXXXXXXX') {
    $missing += $k
  }
}

if ($missing.Count -gt 0) {
  Write-Host ''
  Write-Host "Incomplete deploy\doorbell\.env. Please set: $($missing -join ', ')" -ForegroundColor Yellow
  Write-Host 'Edit deploy\doorbell\.env (never commit it) and re-run .\deploy\doorbell\start-native.ps1.'
  exit 1
}

if (-not (Test-Path -LiteralPath $EufyCli)) {
  Write-Error "eufy-security-ws is not installed. Run 'npm install' inside $NativeDir first."
}
if (-not (Test-Path -LiteralPath $Go2RtcExe)) {
  Write-Error "go2rtc.exe is missing at $Go2RtcExe."
}

New-Item -ItemType Directory -Force -Path $DataDir | Out-Null

$eufyConfigPath = Join-Path $DataDir 'config.json'
$trustedDeviceName = if ($envMap['EUFY_TRUSTED_DEVICE_NAME']) { $envMap['EUFY_TRUSTED_DEVICE_NAME'] } else { 'nexus-gateway' }
$eufyConfigObj = [ordered]@{
  username          = $envMap['EUFY_USERNAME']
  password          = $envMap['EUFY_PASSWORD']
  country           = $envMap['EUFY_COUNTRY']
  trustedDeviceName = $trustedDeviceName
  persistentDir     = $DataDir
  eventDurationSeconds = 10
}
$eufyConfigObj | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $eufyConfigPath -Encoding UTF8

Write-Host 'Starting native Eufy C31 bridge (loopback-only):' -ForegroundColor Cyan
Write-Host '  - eufy-security-ws -> ws://127.0.0.1:3000'
Write-Host '  - go2rtc           -> http://127.0.0.1:1984'
Write-Host "  - Device serial    -> $($envMap['NEXUS_EUFY_DEVICE_SERIAL'])"

$eufyProc = $null
$go2rtcProc = $null
try {
  $eufyProc = Start-Process -FilePath $EufyCli `
    -ArgumentList @('--host', '127.0.0.1', '--port', '3000', '--config', $eufyConfigPath) `
    -WorkingDirectory $NativeDir `
    -NoNewWindow `
    -PassThru

  $go2rtcProc = Start-Process -FilePath $Go2RtcExe `
    -ArgumentList @('-config', $Go2RtcConfig) `
    -WorkingDirectory $DeployDir `
    -NoNewWindow `
    -PassThru

  Write-Host 'Bridge running. Press Ctrl+C to stop both services.' -ForegroundColor Green
  while (-not $eufyProc.HasExited -and -not $go2rtcProc.HasExited) {
    Start-Sleep -Milliseconds 500
  }
} finally {
  if ($eufyProc -and -not $eufyProc.HasExited) {
    Stop-Process -Id $eufyProc.Id -Force -ErrorAction SilentlyContinue
  }
  if ($go2rtcProc -and -not $go2rtcProc.HasExited) {
    Stop-Process -Id $go2rtcProc.Id -Force -ErrorAction SilentlyContinue
  }
  Write-Host 'Stopped native Eufy C31 bridge.' -ForegroundColor Yellow
}
