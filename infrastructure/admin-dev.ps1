param(
  [ValidateSet('start', 'stop', 'status')]
  [string]$Action = 'start',
  [switch]$NoBrowser,
  [switch]$Demo
)

$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$StateDir = Join-Path $Root '.local\admin-preview'
$PidFile = Join-Path $StateDir 'pids.json'
$AdminWebPort = 3009
$AdminApiPort = 35781
$ExpectedDbPort = '55781'

function Get-PortOwner([int]$Port) {
  $conn = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $conn) { return $null }
  $cim = Get-CimInstance Win32_Process -Filter "ProcessId=$($conn.OwningProcess)" -ErrorAction SilentlyContinue
  return [PSCustomObject]@{
    Port        = $Port
    Pid         = [int]$conn.OwningProcess
    Name        = if ($cim) { $cim.Name } else { 'unknown' }
    CommandLine = if ($cim) { [string]$cim.CommandLine } else { '' }
    CreatedAt   = if ($cim -and $cim.CreationDate) { $cim.CreationDate.ToUniversalTime().ToString('o') } else { '' }
  }
}

function Test-OwnedProcess($Entry) {
  if (-not $Entry -or -not $Entry.pid -or -not $Entry.createdAt -or -not $Entry.worktree) { return $false }
  $cim = Get-CimInstance Win32_Process -Filter "ProcessId=$([int]$Entry.pid)" -ErrorAction SilentlyContinue
  if (-not $cim) { return $false }
  $cmd = [string]$cim.CommandLine
  $created = if ($cim.CreationDate) { $cim.CreationDate.ToUniversalTime().ToString('o') } else { '' }
  if (-not $created -or $Entry.createdAt -ne $created) { return $false }
  if (-not $cmd -or ($cmd -notlike "*$($Entry.worktree)*" -and $cmd -notlike "*main.js*" -and $cmd -notlike "*3009*")) { return $false }
  if ($Entry.name -and $cim.Name -ne $Entry.name) { return $false }
  return $true
}

function Stop-OwnedTree($Entry) {
  if (-not (Test-OwnedProcess $Entry)) { return $false }
  & taskkill.exe /PID ([int]$Entry.pid) /T /F | Out-Null
  return $true
}

function Check-IsolatedDatabaseEnv {
  # Clear any inherited shell override so .env is authoritative (A05-09)
  if ($env:DATABASE_URL) { Remove-Item Env:DATABASE_URL -ErrorAction SilentlyContinue }
  $envPath = Join-Path $Root '.env'
  if (-not (Test-Path $envPath)) {
    throw '.env dosyasi bulunamadi. Gizli bilgiler Git disinda tutulmalidir.'
  }
  $dbLine = Get-Content $envPath | Where-Object { $_ -match '^DATABASE_URL=' } | Select-Object -First 1
  if (-not $dbLine) { throw 'DATABASE_URL .env dosyasinda tanimli degil.' }
  $rawUrl = ($dbLine -replace '^DATABASE_URL=', '').Trim().Trim('"').Trim("'")
  $uri = [System.Uri]$rawUrl
  if ($uri.Host -notin @('127.0.0.1', 'localhost')) {
    throw "Izole yerel veritabani disi host engellendi: $($uri.Host)"
  }
  if ("$($uri.Port)" -ne $ExpectedDbPort) {
    throw "Beklenen izole admin DB portu $ExpectedDbPort degil (mevcut: $($uri.Port)). Ana port 3000/5432 korunuyor."
  }
  if ($uri.AbsolutePath -ne '/freightos') {
    throw "Beklenen izole admin veritabani /freightos degil (mevcut: $($uri.AbsolutePath)). Test veya farkli DB ile baslatma engellendi."
  }
}

if ($Action -eq 'status') {
  $mainOk = if (Get-PortOwner 3000) { 'DINLIYOR' } else { 'BOSTA' }
  Write-Host "Ana uygulama (port 3000): $mainOk"
  foreach ($p in @($AdminWebPort, $AdminApiPort)) {
    $owner = Get-PortOwner $p
    if ($owner) {
      Write-Host "Admin port $p -> DINLIYOR (PID $($owner.Pid), $($owner.Name))"
    } else {
      Write-Host "Admin port $p -> BOSTA"
    }
  }
  if (Test-Path $PidFile) {
    $saved = Get-Content $PidFile | ConvertFrom-Json
    Write-Host "Kayitli worktree: $($saved.worktree)"
    Write-Host "API sahibi gecerli: $(Test-OwnedProcess $saved.api) | Web sahibi gecerli: $(Test-OwnedProcess $saved.web)"
  }
  exit 0
}

if ($Action -eq 'stop') {
  if (Test-Path $PidFile) {
    $saved = Get-Content $PidFile | ConvertFrom-Json
    $stoppedApi = Stop-OwnedTree $saved.api
    $stoppedWeb = Stop-OwnedTree $saved.web
    Remove-Item $PidFile -Force -ErrorAction SilentlyContinue
    Write-Host "Durduruldu -> API: $stoppedApi, Web: $stoppedWeb. Ana uygulama (3000) ve DB (55781) korundu."
  } else {
    Write-Host 'Kayitli admin onizleme PID dosyasi bulunamadi. Ilgisiz surec kapatilmadi.'
  }
  exit 0
}

# START (idempotent, verified isolated DB, strict PID ownership checks!)
Check-IsolatedDatabaseEnv

$saved = if (Test-Path $PidFile) { Get-Content $PidFile | ConvertFrom-Json } else { $null }
$existingWeb = Get-PortOwner $AdminWebPort
$existingApi = Get-PortOwner $AdminApiPort

if ($existingWeb) {
  $owned = ($saved -and (Test-OwnedProcess $saved.web) -and $saved.web.pid -eq $existingWeb.Pid)
  if (-not $owned) {
    Write-Error "Port $AdminWebPort baska/bilinmeyen bir surec tarafindan kullaniliyor (PID $($existingWeb.Pid), $($existingWeb.Name)). Ilgisiz surec kapatilmadi."
    exit 2
  }
}
if ($existingApi) {
  $owned = ($saved -and (Test-OwnedProcess $saved.api) -and $saved.api.pid -eq $existingApi.Pid)
  if (-not $owned) {
    Write-Error "Port $AdminApiPort baska/bilinmeyen bir surec tarafindan kullaniliyor (PID $($existingApi.Pid), $($existingApi.Name)). Ilgisiz surec kapatilmadi."
    exit 2
  }
}

# Build prerequisites check
if (-not (Test-Path (Join-Path $Root 'apps\api\dist\src\main.js'))) {
  throw 'API derlemesi bulunamadi (apps/api/dist/src/main.js). Once pnpm build calistirin.'
}
if (-not (Test-Path (Join-Path $Root 'apps\web\.next\BUILD_ID'))) {
  throw 'Web derlemesi bulunamadi (apps/web/.next/BUILD_ID). Once pnpm build calistirin.'
}

New-Item -ItemType Directory -Path $StateDir -Force | Out-Null

# Start isolated PostgreSQL container (fos-admin01) if stopped
$dockerState = docker inspect -f '{{.State.Running}}' fos-admin01 2>$null
if ($dockerState -ne 'true') {
  docker start fos-admin01 | Out-Null
  for ($i = 0; $i -lt 30; $i++) {
    $ready = docker exec fos-admin01 pg_isready -U postgres 2>$null
    if ($LASTEXITCODE -eq 0) { break }
    Start-Sleep -Milliseconds 500
  }
}

$env:FREIGHTOS_API_URL = "http://127.0.0.1:$AdminApiPort"
$env:API_PORT = "$AdminApiPort"
$env:WEB_ORIGINS = "http://localhost:$AdminWebPort,http://127.0.0.1:$AdminWebPort"

$apiRecord = if ($saved -and (Test-OwnedProcess $saved.api)) { $saved.api } else { $null }
if (-not $apiRecord -and -not $existingApi) {
  $apiProc = Start-Process -FilePath 'node' `
    -ArgumentList @('--env-file=.env', 'apps/api/dist/src/main.js') `
    -WorkingDirectory $Root `
    -RedirectStandardOutput (Join-Path $StateDir 'api.log') `
    -RedirectStandardError (Join-Path $StateDir 'api.err.log') `
    -PassThru -WindowStyle Hidden
  $apiCim = Get-CimInstance Win32_Process -Filter "ProcessId=$($apiProc.Id)" -ErrorAction SilentlyContinue
  $apiRecord = @{
    pid       = $apiProc.Id
    name      = if ($apiCim) { $apiCim.Name } else { 'node.exe' }
    createdAt = if ($apiCim -and $apiCim.CreationDate) { $apiCim.CreationDate.ToUniversalTime().ToString('o') } else { '' }
    worktree  = $Root
  }
}

$webRecord = if ($saved -and (Test-OwnedProcess $saved.web)) { $saved.web } else { $null }
if (-not $webRecord -and -not $existingWeb) {
  $webProc = Start-Process -FilePath 'pnpm.cmd' `
    -ArgumentList @('--filter', 'web', 'start', '--hostname', '127.0.0.1', '--port', "$AdminWebPort") `
    -WorkingDirectory $Root `
    -RedirectStandardOutput (Join-Path $StateDir 'web.log') `
    -RedirectStandardError (Join-Path $StateDir 'web.err.log') `
    -PassThru -WindowStyle Hidden
  $webCim = Get-CimInstance Win32_Process -Filter "ProcessId=$($webProc.Id)" -ErrorAction SilentlyContinue
  $webRecord = @{
    pid       = $webProc.Id
    name      = if ($webCim) { $webCim.Name } else { 'cmd.exe' }
    createdAt = if ($webCim -and $webCim.CreationDate) { $webCim.CreationDate.ToUniversalTime().ToString('o') } else { '' }
    worktree  = $Root
  }
}

@{ worktree = $Root; api = $apiRecord; web = $webRecord } | ConvertTo-Json -Depth 4 | Set-Content $PidFile

$healthy = $false
for ($i = 0; $i -lt 50; $i++) {
  try {
    $h = Invoke-WebRequest -Uri "http://127.0.0.1:$AdminApiPort/api/v1/health" -UseBasicParsing -TimeoutSec 2
    $w = Invoke-WebRequest -Uri "http://127.0.0.1:$AdminWebPort/admin?demo=1" -UseBasicParsing -TimeoutSec 2
    if ($h.StatusCode -eq 200 -and $w.StatusCode -eq 200) {
      $healthy = $true
      break
    }
  } catch {}
  Start-Sleep -Milliseconds 500
}

if (-not $healthy) {
  Stop-OwnedTree $webRecord | Out-Null
  Stop-OwnedTree $apiRecord | Out-Null
  Remove-Item $PidFile -Force -ErrorAction SilentlyContinue
  Write-Error "Saglik kontrolu zaman asimina ugradi; yalnizca baslatilan admin surecleri temizlendi. Gunlukler: $StateDir"
  exit 3
}

$targetUrl = if ($Demo) { "http://localhost:$AdminWebPort/admin?demo=1" } else { "http://localhost:$AdminWebPort/admin" }
Write-Host "ADMIN HAZIR (worktree: $Root):"
Write-Host "  Canli (MFA): http://localhost:$AdminWebPort/admin"
Write-Host "  Demo:        http://localhost:$AdminWebPort/admin?demo=1"
if (-not $NoBrowser) {
  $chrome = @(
    "$env:ProgramFiles\Google\Chrome\Application\chrome.exe"
    "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe"
    "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe"
  ) | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -First 1
  if ($chrome) {
    Start-Process -FilePath $chrome -ArgumentList @($targetUrl) | Out-Null
  } else {
    Start-Process $targetUrl | Out-Null
  }
}
exit 0
