<#
.SYNOPSIS
  FreightOS doğrulanmış dal ve commit kimliğiyle yerel geliştirme ortamını başlatır.
  İlgisiz süreçleri veya mevcut veritabanlarını silmez.
#>
param(
  [switch]$DryRun
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

Write-Host '=== FreightOS Master Startup ===' -ForegroundColor Cyan
node scripts/preflight.cjs
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$branch = (git branch --show-current).Trim()
$shortSha = (git rev-parse --short HEAD).Trim()
$env:FREIGHTOS_VERSION = "$branch@$shortSha"
Write-Host "App Identity : $env:FREIGHTOS_VERSION"
Write-Host "Web URL      : http://localhost:3000"
Write-Host "API URL      : http://127.0.0.1:3001/api/v1/health"

if (-not (Test-Path '.env')) {
  Write-Warning '.env dosyası bulunamadı. .env.example dosyasından oluşturup doldurun.'
}

$pgScript = Join-Path $root 'infrastructure\postgres-local.ps1'
if (Test-Path $pgScript) {
  powershell -ExecutionPolicy Bypass -File $pgScript -Action status
  if ($LASTEXITCODE -ne 0 -and -not $DryRun) {
    Write-Host 'Taşınabilir PostgreSQL 17 başlatılıyor...'
    powershell -ExecutionPolicy Bypass -File $pgScript -Action start
  }
}

if ($DryRun) {
  Write-Host 'DryRun tamamlandı; sunucu başlatılmadı.'
  exit 0
}

Write-Host 'API ve Web başlatılıyor (durdurmak için Ctrl+C)...'
pnpm dev
