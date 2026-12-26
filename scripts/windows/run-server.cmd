@echo off
setlocal
cd /d "%~dp0\..\.."
if not exist logs mkdir logs
set "NODE=node"
if exist "%ProgramFiles%\nodejs\node.exe" set "NODE=%ProgramFiles%\nodejs\node.exe"

:loop
echo [%date% %time%] Demarrage du serveur FunZone>> logs\server.log
"%NODE%" server\index.js >> logs\server.log 2>&1
echo [%date% %time%] Serveur arrete (code %ERRORLEVEL%), redemarrage dans 5 secondes.>> logs\server.log
timeout /t 5 /nobreak >nul
goto loop
