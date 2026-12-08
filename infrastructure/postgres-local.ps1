param(
  [Parameter(Mandatory)][ValidateSet('start','stop','status','backup','restore-test')][string]$Action,
  [string]$BackupName
)
$ErrorActionPreference = 'Stop'
$root = Join-Path $env:LOCALAPPDATA 'FreightOS/PostgreSQL17'
$ctl = Join-Path $root 'native/bin/pg_ctl.exe'
$data = Join-Path $root 'data'
$backups = Join-Path $root 'backups'
$restore = Join-Path $root 'restore-check'
$log = Join-Path $root 'postgres.log'
if (-not (Test-Path -LiteralPath $ctl -PathType Leaf) -or
    -not (Test-Path -LiteralPath (Join-Path $data 'PG_VERSION') -PathType Leaf)) {
  throw 'Kalıcı PostgreSQL 17 çalışma alanı bulunamadı. README içindeki yerel kurulum adımlarını izleyin.'
}

function Invoke-PostgresControl([string[]]$Arguments) {
  & $ctl @Arguments
  if ($LASTEXITCODE -ne 0) { throw "pg_ctl başarısız oldu ($LASTEXITCODE)." }
}

switch ($Action) {
  'start' { Invoke-PostgresControl @('-D', $data, '-l', $log, '-o', '-h 127.0.0.1 -p 5433', '-w', 'start') }
  'stop' { Invoke-PostgresControl @('-D', $data, '-m', 'fast', '-w', 'stop') }
  'status' { & $ctl -D $data status; exit $LASTEXITCODE }
  'backup' {
    $name = 'cold-' + (Get-Date -Format 'yyyyMMdd-HHmmss-fff')
    $dest = Join-Path $backups $name
    New-Item -ItemType Directory -Path $backups -Force | Out-Null
    if (Test-Path -LiteralPath $dest) { throw 'Yedek dizini zaten mevcut.' }
    & $ctl -D $data status *> $null
    $running = $LASTEXITCODE -eq 0
    if ($running) { Invoke-PostgresControl @('-D', $data, '-m', 'fast', '-w', 'stop') }
    try {
      if (Test-Path -LiteralPath (Join-Path $data 'postmaster.pid')) { throw 'Veritabanı temiz biçimde durmamış.' }
      Copy-Item -LiteralPath $data -Destination $dest -Recurse
      if (-not (Test-Path -LiteralPath (Join-Path $dest 'PG_VERSION'))) { throw 'Yedek eksik.' }
      Write-Output $dest
    } finally {
      if ($running) { Invoke-PostgresControl @('-D', $data, '-l', $log, '-o', '-h 127.0.0.1 -p 5433', '-w', 'start') }
    }
  }
  'restore-test' {
    if ($BackupName -notmatch '^(cold-[0-9]{8}-[0-9]{6}-[0-9]{3}|before-sprint04-[0-9]{8}-[0-9]{6})$') {
      throw 'Yedek dizininin yalnızca adını -BackupName ile belirtin.'
    }
    $src = Join-Path $backups $BackupName
    if (-not (Test-Path -LiteralPath (Join-Path $src 'PG_VERSION'))) { throw 'Yedek bulunamadı.' }
    if (Get-NetTCPConnection -State Listen -LocalPort 55433 -ErrorAction SilentlyContinue) {
      throw 'Geri yükleme portu 55433 kullanımda.'
    }
    $dest = Join-Path $restore ('verify-' + (Get-Date -Format 'yyyyMMdd-HHmmss-fff'))
    New-Item -ItemType Directory -Path $restore -Force | Out-Null
    Copy-Item -LiteralPath $src -Destination $dest -Recurse
    Invoke-PostgresControl @('-D', $dest, '-l', (Join-Path $restore 'postgres.log'), '-o', '-h 127.0.0.1 -p 55433', '-w', 'start')
    Write-Output "Geri yüklenen küme: $dest"
    Write-Output 'Doğrulama portu: 55433'
  }
}
