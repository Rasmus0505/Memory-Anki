@echo off
setlocal EnableExtensions
rem One-click live dev mode (for studying while coding).
rem Starts the API on 8012 with auto-reload (Python edits restart it) and the Vite dev server on 5173
rem (frontend edits hot-update the open page), then opens http://localhost:5173/freestyle-2.
rem It takes over port 8012 from the shared service, so run "start-all.bat stop" first if that is running.
rem Do NOT set MEMORY_ANKI_E2E here: that disables the /api proxy.

cd /d "%~dp0" || (
  echo [ERROR] Repo root not found.
  pause
  exit /b 1
)

python tools\dev_server.py
set "EXIT_CODE=%ERRORLEVEL%"
if not "%EXIT_CODE%"=="0" (
  echo.
  echo [ERROR] Dev mode failed. See logs\api.log and logs\web-dev.log
  pause
  exit /b %EXIT_CODE%
)

echo.
echo Dev mode is running. Close this window or run "start-all.bat stop" to stop it.
pause
endlocal
