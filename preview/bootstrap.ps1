param($Action,$Root)
$ErrorActionPreference='Stop'
$ProgressPreference='SilentlyContinue'
Set-Location -LiteralPath $Root
function Progress-Text($text){[IO.File]::WriteAllText("$Root\status.txt",$text)}
function Install-Archive($url,$hash,$folder,$file){
    $tmp="$Root\$([guid]::NewGuid())"
    New-Item -ItemType Directory $tmp | Out-Null
    curl.exe -fsSL --proto '=https' --proto-redir '=https' --retry 2 $url -o "$tmp\download"
    if($LASTEXITCODE -or (Get-FileHash "$tmp\download").Hash -ne $hash){throw "İndirme doğrulanamadı. Bağlantınızı denetleyin ($folder)."}
    New-Item -ItemType Directory "$tmp\out" | Out-Null
    tar.exe -xf "$tmp\download" -C "$tmp\out"
    if($LASTEXITCODE){throw "$folder arşivi açılamadı."}
    Move-Item -LiteralPath "$tmp\out$file" -Destination "$Root\$folder"
    Remove-Item -LiteralPath "$tmp\download"
}
try {
    $lock=[IO.File]::Open("$Root\run.lock",'OpenOrCreate','ReadWrite','None')
    $env:NODE_USE_SYSTEM_CA='1'
    $env:GIT_TERMINAL_PROMPT='0'
    $env:GCM_INTERACTIVE='Never'
    $env:Path="$Root\git\cmd;$env:Path"
    if(!(Get-Command git.exe -ErrorAction SilentlyContinue) -and $Action -ne 'stop' -and !(Test-Path active.json)){
        Progress-Text 'Git yükleniyor'
        Install-Archive https://github.com/git-for-windows/git/releases/download/v2.56.1.windows.2/MinGit-2.56.1.2-64-bit.zip e9a9cad9be796c049d2bf709aadb728d85615011675b8e0c67548bda66f30d28 git ''
        if(!(Get-Command git.exe -ErrorAction SilentlyContinue)){throw 'Git başlatılamadı.'}
    }
    Progress-Text 'Node.js 24 denetleniyor'
    $env:Path="$Root\node;$Root;$env:Path"
    if(!(Get-Command node.exe -ErrorAction SilentlyContinue) -or (node.exe -v) -notmatch '^v24\.'){
        Install-Archive https://nodejs.org/dist/v24.23.0/node-v24.23.0-win-x64.zip 7f8cb5585b380e593928948c25f94dedea987f5f5a8d51fbbf3b2a1511cc8772 node \node-v24.23.0-win-x64
    }
    if((node.exe -v) -notmatch '^v24\.'){throw 'Node.js 24 başlatılamadı.'}
    if(!(Test-Path pnpm\bin\pnpm.cjs)){
        Progress-Text 'pnpm 9.1.0 yükleniyor'
        Install-Archive https://registry.npmjs.org/pnpm/-/pnpm-9.1.0.tgz 22E36FBA7F4880ECF749A5CA128B8435DA085ECD49575E7FB9E64D6BF4FAD394 pnpm \package
    }
    '@node.exe "%~dp0pnpm\bin\pnpm.cjs" %*' | Set-Content pnpm.cmd -Encoding ascii
    if((node.exe pnpm/bin/pnpm.cjs -v) -ne '9.1.0'){throw 'pnpm sürümü doğrulanamadı.'}
    if(!(Test-Path pg\bin\pg_ctl.exe)){
        Progress-Text 'PostgreSQL 17 yükleniyor'
        Install-Archive https://registry.npmjs.org/@embedded-postgres/windows-x64/-/windows-x64-17.12.0-beta.19.tgz 7ABB702ED3B9B82FE2807E48938F53638EE61F91F9F79454895C28B9205B956A pg \package\native
    }
    if((& .\pg\bin\postgres.exe --version) -notmatch '17\.'){throw 'PostgreSQL 17 doğrulanamadı.'}
    node.exe "$PSScriptRoot\worker.cjs" $Action
    exit $LASTEXITCODE
} catch {
    if($lock){Progress-Text $_.Exception.Message}
    exit 1
} finally {if($lock){$lock.Dispose()}}
