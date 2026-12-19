@echo off
setlocal
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start-master.ps1"
if errorlevel 1 (
  echo.
  echo FreightOS baslatilamadi. Yukaridaki hata mesajini kontrol edin.
  pause
  exit /b %errorlevel%
)
