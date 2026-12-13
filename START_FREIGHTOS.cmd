@echo off
setlocal
cd /d "%~dp0"
powershell.exe -NoProfile -Command "$ErrorActionPreference='Stop'; $trees=git -c core.quotePath=false worktree list --porcelain; foreach($branch in 'codex/driver-access','codex/refused-delivery-redirect','codex/sprint-11.5.3','sprint/11.5-multi-vehicle-consolidation'){ foreach($line in $trees){ if($line.StartsWith('worktree ')){$dir=$line.Substring(9)}; if($line -eq ('branch refs/heads/'+$branch)){ Set-Location -LiteralPath $dir; & ./infrastructure/windows-dev.ps1 start; exit 0 } } }; throw 'Sprint 11.5 worktree not found.'"
if errorlevel 1 (
  echo FreightOS start failed. Check the error above.
  if not defined FREIGHTOS_NO_PAUSE pause
  exit /b 1
)
