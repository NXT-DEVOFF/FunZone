# Enregistre les taches Windows de FUNZONE :
#  - FunZone Server  : demarrage au boot + redemarrage automatique du serveur Node
#  - FunZone Proxy   : demarrage au boot + redemarrage automatique de Caddy (HTTPS)
#  - FunZone Backup  : sauvegarde quotidienne a 03:30 (base + audios, retention BACKUP_KEEP)
# Ouvre aussi les ports 80 et 443 dans le pare-feu Windows.
# A lancer dans un PowerShell administrateur :  powershell -ExecutionPolicy Bypass -File scripts\windows\install-tasks.ps1
param(
  [switch]$Start
)

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path

function Register-FunZoneTask {
  param([string]$Name, [string]$Script, [string]$Description, [object]$Trigger, [object]$Settings)
  $action = New-ScheduledTaskAction -Execute 'cmd.exe' -Argument ('/c "' + (Join-Path $PSScriptRoot $Script) + '"') -WorkingDirectory $root
  $principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
  Register-ScheduledTask -TaskName $Name -Action $action -Trigger $Trigger -Settings $Settings -Principal $principal -Description $Description -Force | Out-Null
}

$longSettings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
  -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -MultipleInstances IgnoreNew

$bootTrigger = New-ScheduledTaskTrigger -AtStartup
$bootTrigger.Delay = 'PT15S'

Register-FunZoneTask -Name 'FunZone Server' -Script 'run-server.cmd' -Trigger $bootTrigger -Settings $longSettings `
  -Description 'FUNZONE - serveur Node (127.0.0.1:3001), redemarre automatiquement en cas d arret.'
Register-FunZoneTask -Name 'FunZone Proxy' -Script 'run-proxy.cmd' -Trigger $bootTrigger -Settings $longSettings `
  -Description 'FUNZONE - reverse proxy HTTPS Caddy (ports 80/443), redemarre automatiquement en cas d arret.'

$backupTrigger = New-ScheduledTaskTrigger -Daily -At '03:30'
$backupSettings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
  -ExecutionTimeLimit (New-TimeSpan -Hours 1) -MultipleInstances IgnoreNew
Register-FunZoneTask -Name 'FunZone Backup' -Script 'backup.cmd' -Trigger $backupTrigger -Settings $backupSettings `
  -Description 'FUNZONE - sauvegarde quotidienne de la base SQLite et des audios (03:30).'

foreach ($rule in @(@('FunZone HTTP (80)', '80'), @('FunZone HTTPS (443)', '443'))) {
  if (-not (Get-NetFirewallRule -DisplayName $rule[0] -ErrorAction SilentlyContinue)) {
    New-NetFirewallRule -DisplayName $rule[0] -Direction Inbound -Action Allow -Protocol TCP -LocalPort ([int]$rule[1]) -Profile Any | Out-Null
  }
}

if ($Start) {
  Start-ScheduledTask -TaskName 'FunZone Proxy'
  Start-ScheduledTask -TaskName 'FunZone Server'
}

Get-ScheduledTask -TaskName 'FunZone Server', 'FunZone Proxy', 'FunZone Backup' | Select-Object TaskName, State | Format-Table -AutoSize
