@echo off
setlocal
cd /d "%~dp0"
if exist "infrastructure\windows-dev.ps1" if exist "package.json" (
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File "infrastructure\windows-dev.ps1" start
  exit /b
)
start "" powershell.exe -NoProfile -STA -WindowStyle Hidden -ExecutionPolicy Bypass -File "%~dp0preview\launcher.ps1" start
