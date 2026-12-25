@echo off
setlocal
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "infrastructure\admin-dev.ps1" status
exit /b %ERRORLEVEL%
