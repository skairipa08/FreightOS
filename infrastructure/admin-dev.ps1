param(
  [ValidateSet('start', 'stop', 'status')]
  [string]$Action = 'start'
)

$ErrorActionPreference = 'Stop'
$Root = Resolve-Path (Join-Path $PSScriptRoot '..')
$StateDir = Join-Path $Root '.local\admin-preview'
$PidFile = Join-Path $StateDir 'pids.json'
$AdminWebPort = 3009
$AdminApiPort = 35781

function Test-PortOwner([int]$Port) {
  $conn = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $conn) { return $null }
  $proc = Get-Process -Id $conn.OwningProcess -ErrorAction SilentlyContinue
  return [PSCustomObject]@{
    Port = $Port
    Pid  = $conn.OwningProcess
    Name = if ($proc) { $proc.ProcessName } else { 'unknown' }
  }
}

if ($Action -eq 'status') {
  foreach ($p in @($AdminWebPort, $AdminApiPort)) {
    $owner = Test-PortOwner $p
    if ($owner) { Write-Host "Port $p -> DINLIYOR (PID $($owner.Pid), $($owner.Name))" }
    else { Write-Host "Port $p -> BOSTA" }
  }
  exit 0
}

if ($Action -eq 'stop') {
  if (Test-Path $PidFile) {
    $saved = Get-Content $PidFile | ConvertFrom-Json
    foreach ($id in @($saved.webPid, $saved.apiPid)) {
      if ($id) { Stop-Process -Id $id -Force -ErrorAction SilentlyContinue }
    }
    Remove-Item $PidFile -Force -ErrorAction SilentlyContinue
    Write-Host 'Admin onizleme surecleri durduruldu. Ana uygulama (3000) korundu.'
  } else {
    Write-Host 'Kayitli admin onizleme sureci bulunamadi.'
  }
  exit 0
}

# START (idempotent, never kills unrelated processes, keeps port 3000 untouched!)
if (-not (Test-Path (Join-Path $Root '.env'))) {
  Write-Error '.env dosyasi bulunamadi. Gizli bilgiler Git disinda tutulmalidir.'
  exit 1
}

$existingWeb = Test-PortOwner $AdminWebPort
$existingApi = Test-PortOwner $AdminApiPort
$saved = if (Test-Path $PidFile) { Get-Content $PidFile | ConvertFrom-Json } else { $null }

if ($existingWeb -and (-not $saved -or $saved.webPid -ne $existingWeb.Pid)) {
  Write-Error "Port $AdminWebPort baska bir surec tarafindan kullaniliyor (PID $($existingWeb.Pid), $($existingWeb.Name)). Ilgisiz surec kapatilmadi."
  exit 2
}
if ($existingApi -and (-not $saved -or $saved.apiPid -ne $existingApi.Pid)) {
  Write-Error "Port $AdminApiPort baska bir surec tarafindan kullaniliyor (PID $($existingApi.Pid), $($existingApi.Name)). Ilgisiz surec kapatilmadi."
  exit 2
}

New-Item -ItemType Directory -Path $StateDir -Force | Out-Null

# Start isolated PostgreSQL container if stopped
docker start fos-admin01 | Out-Null

$env:FREIGHTOS_API_URL = "http://127.0.0.1:$AdminApiPort"
$env:API_PORT = "$AdminApiPort"
$env:WEB_ORIGINS = "http://localhost:$AdminWebPort,http://127.0.0.1:$AdminWebPort"

$apiPid = $saved.apiPid
if (-not $existingApi) {
  $apiProc = Start-Process -FilePath 'node' `
    -ArgumentList @('--env-file=.env', 'apps/api/dist/src/main.js') `
    -WorkingDirectory $Root `
    -RedirectStandardOutput (Join-Path $StateDir 'api.log') `
    -RedirectStandardError (Join-Path $StateDir 'api.err.log') `
    -PassThru -WindowStyle Hidden
  $apiPid = $apiProc.Id
}

$webPid = $saved.webPid
if (-not $existingWeb) {
  $webProc = Start-Process -FilePath 'pnpm.cmd' `
    -ArgumentList @('--filter', 'web', 'start', '--hostname', '127.0.0.1', '--port', "$AdminWebPort") `
    -WorkingDirectory $Root `
    -RedirectStandardOutput (Join-Path $StateDir 'web.log') `
    -RedirectStandardError (Join-Path $StateDir 'web.err.log') `
    -PassThru -WindowStyle Hidden
  $webPid = $webProc.Id
}

@{ apiPid = $apiPid; webPid = $webPid } | ConvertTo-Json | Set-Content $PidFile

# Health checks
for ($i = 0; $i -lt 40; $i++) {
  try {
    $h = Invoke-WebRequest -Uri "http://127.0.0.1:$AdminApiPort/api/v1/health" -UseBasicParsing -TimeoutSec 2
    $w = Invoke-WebRequest -Uri "http://127.0.0.1:$AdminWebPort/admin?demo=1" -UseBasicParsing -TimeoutSec 2
    if ($h.StatusCode -eq 200 -and $w.StatusCode -eq 200) {
      Write-Host "ADMIN HAZIR:"
      Write-Host "  Demo: http://localhost:$AdminWebPort/admin?demo=1"
      Write-Host "  Canli (MFA): http://localhost:$AdminWebPort/admin"
      exit 0
    }
  } catch {}
  Start-Sleep -Milliseconds 500
}

Write-Error "Saglik kontrolu zaman asimina ugradi. Gunlukler: $StateDir"
exit 3
