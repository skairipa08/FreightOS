<#
.SYNOPSIS
  FreightOS doğrulanmış dal ve commit kimliğiyle yerel tam yığın geliştirme ortamını başlatır.
  İlgisiz süreçleri kapatmaz ve mevcut veritabanı verilerini silmez.
#>
param(
  [switch]$DryRun,
  [switch]$NoBrowser
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$logDir = Join-Path $root '.data\windows-dev'
New-Item -ItemType Directory -Path $logDir -Force | Out-Null
$logFile = Join-Path $logDir 'master-start.log'
Start-Transcript -Path $logFile -Append | Out-Null

function Test-PortInUse([int]$Port) {
  $conn = Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue | Select-Object -First 1
  return $null -ne $conn
}

try {
  Write-Host '=== FreightOS Master Startup ===' -ForegroundColor Cyan
  if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    throw 'Node.js bulunamadı. Node.js 24+ kurulu olmalıdır.'
  }
  if (-not (Get-Command pnpm -ErrorAction SilentlyContinue)) {
    throw 'pnpm bulunamadı. pnpm 9.1.0 kurulu olmalıdır.'
  }

  node scripts/preflight.cjs
  if ($LASTEXITCODE -ne 0) {
    throw 'Preflight depo/dal doğrulaması başarısız oldu.'
  }

  $branch = (git branch --show-current).Trim()
  $shortSha = (git rev-parse --short HEAD).Trim()
  $env:FREIGHTOS_VERSION = "$branch@$shortSha"
  Write-Host "Uygulama kimliği : $env:FREIGHTOS_VERSION"
  Write-Host "Worktree         : $root"
  Write-Host "Web URL          : http://localhost:3000"
  Write-Host "API Sağlık URL   : http://127.0.0.1:3001/api/v1/health"
  Write-Host "Günlük dosyası   : $logFile"

  if (-not (Test-Path '.env')) {
    throw '.env dosyası bulunamadı. .env.example dosyasından kopyalayıp gerekli yerel değerleri doldurun.'
  }
  if (-not (Test-Path 'node_modules')) {
    throw 'Bağımlılıklar yüklü değil. Önce "pnpm install --frozen-lockfile" çalıştırın.'
  }

  $pgInUse = Test-PortInUse 5433
  $apiInUse = Test-PortInUse 3001
  $webInUse = Test-PortInUse 3000
  Write-Host ("Port durumu      : 5433(PG)={0} | 3001(API)={1} | 3000(Web)={2}" -f $pgInUse, $apiInUse, $webInUse)

  if ($apiInUse -or $webInUse) {
    Write-Warning '3000 veya 3001 portu zaten kullanımda. İlgisiz süreçlere dokunulmadı; eski bir FreightOS örneği çalışıyorsa önce onu kapatın.'
  }

  $pgScript = Join-Path $root 'infrastructure\postgres-local.ps1'
  if (Test-Path $pgScript) {
    powershell -ExecutionPolicy Bypass -File $pgScript -Action status | Out-Null
    $pgRunning = ($LASTEXITCODE -eq 0)
    Write-Host ("PG17 durumu      : {0}" -f ($(if ($pgRunning) { 'Çalışıyor' } else { 'Durdurulmuş' })))
    if (-not $pgRunning -and -not $DryRun) {
      Write-Host 'Taşınabilir PostgreSQL 17 başlatılıyor...'
      powershell -ExecutionPolicy Bypass -File $pgScript -Action start
      if ($LASTEXITCODE -ne 0) { throw 'Taşınabilir PostgreSQL 17 başlatılamadı.' }
    }
  }

  if ($DryRun) {
    Write-Host 'DryRun tamamlandı; sunucu süreçleri başlatılmadı.'
    exit 0
  }

  if ($apiInUse -or $webInUse) {
    throw 'Port 3000 veya 3001 dolu olduğu için yeni sunucu başlatılmadı.'
  }

  Write-Host 'API ve Web başlatılıyor (durdurmak için bu pencerede Ctrl+C)...'
  if (-not $NoBrowser) {
    Start-Job -ScriptBlock {
      for ($i = 0; $i -lt 45; $i++) {
        try {
          $r = Invoke-WebRequest -Uri 'http://127.0.0.1:3001/api/v1/health' -UseBasicParsing -TimeoutSec 2
          if ($r.StatusCode -eq 200) {
            $w = Invoke-WebRequest -Uri 'http://127.0.0.1:3000/' -UseBasicParsing -TimeoutSec 2
            if ($w.StatusCode -eq 200) {
              Start-Process 'http://localhost:3000'
              break
            }
          }
        } catch {}
        Start-Sleep -Seconds 2
      }
    } | Out-Null
  }

  pnpm dev
} finally {
  Stop-Transcript | Out-Null
}
