param([Parameter(Mandatory)][ValidateSet('start','stop')]$Action, [switch]$NoBrowser)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath (Split-Path $PSScriptRoot)
$root = (Get-Location).Path
$runtime = Join-Path $root '.data\windows-dev'
New-Item -ItemType Directory -Force -Path $runtime | Out-Null
$lock = [IO.File]::Open("$runtime\lock", 'OpenOrCreate', 'ReadWrite', 'None')
$state = "$runtime\servers.json"
$servers = @()
$webPort = if ($env:FREIGHTOS_WEB_PORT) { [int]$env:FREIGHTOS_WEB_PORT } else { 3000 }
$apiPort = if ($env:FREIGHTOS_API_PORT) { [int]$env:FREIGHTOS_API_PORT } else { 3001 }
$url = "http://localhost:$webPort"

function Test-OwnedServer($entry) {
    $proc = Get-CimInstance Win32_Process -Filter "ProcessId=$([int]$entry.id)"
    return ($proc.Name -eq 'node.exe' -and $proc.CommandLine.Contains("--title=freightos-$($entry.token) ") -and
        $proc.CreationDate.ToUniversalTime().Ticks.ToString() -eq $entry.created)
}

function Stop-DevServers {
    foreach ($entry in $script:servers) {
        for ($attempt=0; $attempt -lt 3 -and (Test-OwnedServer $entry); $attempt++) {
            & taskkill.exe /PID $entry.id /T /F | Out-Null
            Start-Sleep -Milliseconds 200
        }
        if (Test-OwnedServer $entry) { throw "Cannot stop $($entry.name)" }
    }
    $script:servers = @()
    if (Test-Path $state) { Remove-Item -LiteralPath $state }
}

function Start-DevServer($name, $folder, $arguments) {
    $token = [guid]::NewGuid().ToString('N')
    $options = @{
        WorkingDirectory="$root\$folder"; WindowStyle='Hidden'; PassThru=$true
        ArgumentList="--title=freightos-$token $arguments"
        RedirectStandardOutput="$runtime\$name.log"; RedirectStandardError="$runtime\$name.err.log"
    }
    $proc = Start-Process node.exe @options
    $info = Get-CimInstance Win32_Process -Filter "ProcessId=$($proc.Id)"
    if (!$info) { throw "$name exited. Check $runtime" }
    $script:servers += [pscustomobject]@{name=$name; id=$proc.Id; token=$token; version=$version
        created=$info.CreationDate.ToUniversalTime().Ticks.ToString()}
    ConvertTo-Json -InputObject $script:servers | Set-Content -LiteralPath $state
}

function Test-DevTileReady($response, [string]$property) {
    if ($response.StatusCode -ne 200) { return $false }
    try {
        $health = ConvertFrom-Json -InputObject $response.Content -ErrorAction Stop
        $flag = $health.$property
        return ($flag -is [bool] -and $flag)
    } catch { return $false }
}

function Wait-DevHttp($address, $expected) {
    $deadline = (Get-Date).AddSeconds(90)
    do {
        try {
            $response = Invoke-WebRequest -UseBasicParsing -Uri $address -TimeoutSec 12
            if ($response.StatusCode -eq 200 -and $response.Content -match $expected) { return }
        } catch { $lastError = $_.Exception.Message }
        Start-Sleep -Seconds 1
    } while ((Get-Date) -lt $deadline)
    throw "Not ready: $address $lastError. Check $runtime"
}

try {
    if (Test-Path $state) { $servers = @(Get-Content -Raw $state | ConvertFrom-Json | ForEach-Object { $_ }) }
    $pilot = (Test-Path .env) -and (Select-String -Path .env -Quiet -Pattern '^FREIGHTOS_LOCAL_PILOT=1$')
    if ($Action -eq 'stop') {
        Stop-DevServers
        if ($pilot) {
            node scripts/pilot-db.cjs stop
            if ($LASTEXITCODE) { throw 'Pilot database stop failed' }
        }
        Write-Host 'FreightOS stopped. Shared PostgreSQL untouched.'
        return
    }
    $branch = git branch --show-current
    # The caller can pin a linked checkout. Direct launches use the checked-out branch.
    if (!$branch -or ($env:FREIGHTOS_EXPECTED_BRANCH -and $branch -ne $env:FREIGHTOS_EXPECTED_BRANCH) -or (git rev-parse --show-toplevel) -ne $root.Replace('\','/')) { throw 'Wrong worktree' }
    if (!(Test-Path 'docs/screenshots/sprint-11.1-integration/overview-dark.png')) { throw 'Missing approved workspace reference.' }
    $version = "$branch @$(git rev-parse HEAD)"
    Write-Host "FreightOS $version"
    Get-Command node.exe,pnpm.cmd -ErrorAction Stop | Out-Null
    if (!(Test-Path .env) -or !(Test-Path apps/web/node_modules/next/dist/bin/next)) {
        throw 'Configure .env and run pnpm install --frozen-lockfile in the development worktree.'
    }
    $env:NODE_USE_SYSTEM_CA = '1'
    $env:NODE_ENV = 'development'
    $env:FREIGHTOS_VERSION = $version
    $env:FREIGHTOS_API_URL = "http://127.0.0.1:$apiPort"
    $env:API_HOST = '127.0.0.1'
    $env:API_PORT = "$apiPort"
    $env:WEB_ORIGINS = $url
    if ($pilot) {
        node scripts/pilot-db.cjs start
        if ($LASTEXITCODE) { throw 'Isolated pilot database unavailable' }
    } else {
        node --env-file=.env -e "try {const u=new URL(process.env.DATABASE_URL); if(+process.versions.node.split('.')[0]<24 || u.protocol!=='postgresql:' || u.host!=='127.0.0.1:5433' || u.pathname!=='/freightos' || u.username!=='freightos' || !u.password || u.search) process.exit(1)} catch {process.exit(1)}"
        if ($LASTEXITCODE) { throw 'Require Node 24+ and local freightos DATABASE_URL on 127.0.0.1:5433.' }
        $pg = "$env:LOCALAPPDATA\FreightOS\PostgreSQL17"
        & "$pg\native\bin\pg_ctl.exe" -D "$pg\data" status | Out-Null
        if ($LASTEXITCODE -eq 3) { & "$PSScriptRoot\postgres-local.ps1" -Action start }
        elseif ($LASTEXITCODE) { throw 'Cannot verify native PostgreSQL 17 cluster.' }
    }
    $packages = 'contracts','cpie','routing','documents','matching'
    $reuse = $servers.Count -eq ($packages.Count + 3) -and !($servers | Where-Object {
        $_.version -ne $version -or !(Test-OwnedServer $_)
    })
    if (!$reuse) {
        Stop-DevServers
        $busy = [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners() |
            Where-Object { $_.Port -in $webPort,$apiPort }
        if ($busy) { throw "Port(s) occupied: $($busy.Port). No unrelated process stopped." }
        $starting = $true
        pnpm.cmd db:migrate
        if ($LASTEXITCODE) { throw 'Migration failed' }
        pnpm.cmd exec turbo build --filter=api... --force
        if ($LASTEXITCODE) { throw 'Workspace / API compilation failed' }
        if ($pilot) {
            node --env-file=.env apps/api/dist/seed.js
            if ($LASTEXITCODE) { throw 'Pilot seed failed' }
        }
        node --env-file=.env apps/api/dist/catalog-cli.js seed | Set-Content "$runtime\catalog.json"
        if ($LASTEXITCODE) { throw 'Catalog import failed' }
        foreach ($package in $packages) {
            Start-DevServer $package "packages\$package" 'node_modules/typescript/bin/tsc --watch --preserveWatchOutput --locale en --pretty false'
        }
        Start-DevServer compiler 'apps\api' 'node_modules/typescript/bin/tsc --watch --preserveWatchOutput --locale en --pretty false'
        # Let initial watch compiles finish before the API can report readiness.
        $deadline = (Get-Date).AddSeconds(90)
        foreach ($name in ($packages + 'compiler')) {
            while (!(Select-String -Quiet -Path "$runtime\$name.log" -SimpleMatch 'Found 0 errors. Watching')) {
                if ((Get-Date) -gt $deadline) { throw "Compiler not ready. Check $runtime\$name.log" }
                Start-Sleep -Milliseconds 400
            }
        }
        $watch = ($packages | ForEach-Object { "../../packages/$_/dist" }) -join ' '
        Start-DevServer api 'apps\api' "--env-file=../../.env ../../scripts/watch-api.cjs $watch"
        Wait-DevHttp "http://127.0.0.1:$apiPort/api/v1/ready" 'ready'
        Start-DevServer web 'apps\web' "node_modules/next/dist/bin/next dev --hostname 127.0.0.1 --port $webPort"
    }
    Wait-DevHttp "$url/api/v1/health" '"status":"ok"'
    Wait-DevHttp "$url/api/v1/ready" 'ready'
    Wait-DevHttp $url ([regex]::Escape($version))
    foreach ($entry in $servers) { if (!(Test-OwnedServer $entry)) { throw "$($entry.name) exited. Check $runtime" } }

    # Local map infrastructure check (PMTiles vector archive + loopback Valhalla gateway).
    # Non-fatal so core ERP/API development still starts if Docker or optional map archives are absent.
    $mapDataDir = if ($env:MAP_TILES_DATA_DIR) { $env:MAP_TILES_DATA_DIR } else { 'D:\FreightOS-map-data' }
    if (Test-Path (Join-Path $mapDataDir 'active.json')) {
        try {
            $tileHealth = Invoke-WebRequest -UseBasicParsing -Uri "$url/api/map-tiles/health" -TimeoutSec 5
            if (Test-DevTileReady $tileHealth 'pmtilesReady') {
                Write-Host "Map tiles OK: $url/api/map-tiles/health"
            } else {
                Write-Warning "Map tiles archive unhealthy. Inspect $url/api/map-tiles/health"
            }
        } catch {
            Write-Warning "Map tiles endpoint not ready yet: $($_.Exception.Message)"
        }
    } else {
        Write-Warning "PMTiles archive missing at $mapDataDir\active.json. See infrastructure/map-tiles/README.md"
    }

    $valhallaUp = $false
    foreach ($vp in 18077, 8077) {
        try {
            $vh = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:$vp/health" -TimeoutSec 3
            if (Test-DevTileReady $vh 'localTilesReady') {
                $valhallaUp = $true
                Write-Host "Valhalla gateway OK: http://127.0.0.1:$vp/health"
                break
            }
        } catch {}
    }
    if (!$valhallaUp -and (Get-Command docker.exe -ErrorAction SilentlyContinue)) {
        try {
            & docker.exe info --format '{{.ServerVersion}}' 2>$null | Out-Null
            if ($LASTEXITCODE -ne 0 -and (Test-Path "$env:ProgramFiles\Docker\Docker\resources\com.docker.backend.exe")) {
                Write-Host 'Starting Docker backend for self-hosted Valhalla...'
                Start-Process -FilePath "$env:ProgramFiles\Docker\Docker\resources\com.docker.backend.exe" -WindowStyle Hidden
                Start-Sleep -Seconds 6
            }
            $exists = & docker.exe inspect freightos-valhalla-valhalla-gateway-1 --format '{{.State.Status}}' 2>$null
            if ($LASTEXITCODE -eq 0 -and $exists -and $exists -ne 'running') {
                Write-Host 'Starting loopback Valhalla container (freightos-valhalla-valhalla-gateway-1)...'
                & docker.exe start freightos-valhalla-valhalla-gateway-1 | Out-Null
                Start-Sleep -Seconds 4
            }
            $vh = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:18077/health' -TimeoutSec 5
            if (Test-DevTileReady $vh 'localTilesReady') {
                $valhallaUp = $true
                Write-Host 'Valhalla gateway OK: http://127.0.0.1:18077/health'
            }
        } catch {
            Write-Warning "Valhalla container could not be started automatically: $($_.Exception.Message)"
        }
    }
    try {
        $geoHealth = Invoke-WebRequest -UseBasicParsing -Uri "$url/api/map-geocoding?mode=health" -TimeoutSec 5
        if ($geoHealth.StatusCode -eq 200 -and $geoHealth.Content -match '"geocodingReady":true') {
            Write-Host "Geocoding OK: $url/api/map-geocoding (FTS5 OSM index)"
        } else {
            Write-Warning "Geocoding index unavailable; inspect $url/api/map-geocoding?mode=health"
        }
    } catch {
        Write-Warning "Geocoding endpoint check failed: $($_.Exception.Message)"
    }
    if (!$valhallaUp) {
        Write-Warning 'Valhalla loopback gateway offline; /map-demo route calculation will report UNAVAILABLE (no straight-line fallback).'
    }

    Write-Host "$url ready. Logs: $runtime"
    # Keep extension-injected attributes out of React hydration. Preserve the user's usual profile.
    if ($NoBrowser) { return }
    $browser = @(
        "$env:ProgramFiles\Google\Chrome\Application\chrome.exe"
        "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe"
    ) | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
    if ($browser) {
        Start-Process -FilePath $browser -ArgumentList @(
            '--no-first-run', '--no-default-browser-check', '--disable-extensions',
            ('--user-data-dir="' + $runtime + '\browser"'), "$url/app/overview"
        )
    } else {
        Write-Warning 'Use an extension-free browser for local visual checks.'
        Start-Process "$url/app/overview"
    }
} catch {
    if ($starting -and $script:servers.Count) { Stop-DevServers }
    throw
} finally { $lock.Dispose() }
