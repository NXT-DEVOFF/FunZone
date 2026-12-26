@echo off
setlocal
cd /d "%~dp0\..\.."
if not exist logs mkdir logs
set "NODE=node"
if exist "%ProgramFiles%\nodejs\node.exe" set "NODE=%ProgramFiles%\nodejs\node.exe"
echo [%date% %time%] Sauvegarde planifiee>> logs\backup.log
"%NODE%" scripts\backup.js >> logs\backup.log 2>&1
echo [%date% %time%] Fin de la sauvegarde (code %ERRORLEVEL%)>> logs\backup.log
