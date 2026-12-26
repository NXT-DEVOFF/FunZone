@echo off
setlocal
cd /d "%~dp0\..\.."
set "ROOT_CRT=%CD%\deploy\caddy-data\caddy\pki\authorities\local\root.crt"
if not exist "%ROOT_CRT%" (
  echo Certificat racine local introuvable : "%ROOT_CRT%".
  echo Demarre d'abord le proxy : powershell -ExecutionPolicy Bypass -File scripts\windows\install-tasks.ps1 -Start
  exit /b 1
)
echo Installation du certificat racine local de Caddy dans le magasin Windows (administrateur requis)...
certutil -addstore -f Root "%ROOT_CRT%" >nul
if errorlevel 1 (
  echo Echec : lance ce script dans un terminal administrateur.
  exit /b 1
)
echo Certificat local approuve : https://localhost est reconnu par le navigateur.
