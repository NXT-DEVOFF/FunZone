@echo off
setlocal
cd /d "%~dp0\..\.."
if not exist logs mkdir logs
set "CADDY=%~dp0..\..\deploy\bin\caddy.exe"
set "XDG_DATA_HOME=%~dp0..\..\deploy\caddy-data"
set "XDG_CONFIG_HOME=%~dp0..\..\deploy\caddy-config"
if not exist "%XDG_DATA_HOME%" mkdir "%XDG_DATA_HOME%"
if not exist "%XDG_CONFIG_HOME%" mkdir "%XDG_CONFIG_HOME%"

:loop
echo [%date% %time%] Demarrage du proxy HTTPS (Caddy)>> logs\proxy.log
if not exist "%CADDY%" (
  echo [%date% %time%] Caddy introuvable : "%CADDY%". Telecharge caddy.exe dans deploy\bin.>> logs\proxy.log
  timeout /t 30 /nobreak >nul
  goto loop
)
"%CADDY%" run --config deploy\Caddyfile --adapter caddyfile --envfile .env >> logs\proxy.log 2>&1
echo [%date% %time%] Proxy arrete (code %ERRORLEVEL%), redemarrage dans 5 secondes.>> logs\proxy.log
timeout /t 5 /nobreak >nul
goto loop
