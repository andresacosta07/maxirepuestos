# Agenda un backup diario de la base de datos (Programador de tareas de Windows).
# Ejecutar una vez:  powershell -ExecutionPolicy Bypass -File scripts\schedule-backup.ps1            (a las 11:30 pm)
#                    powershell -ExecutionPolicy Bypass -File scripts\schedule-backup.ps1 -At 08:00pm
# Para quitarlo:     ... -Remove
param([string]$At = '11:30pm', [switch]$Remove)
$ErrorActionPreference = 'Stop'
$task = 'MAXIREPUESTOS backup diario'
if ($Remove) {
  Unregister-ScheduledTask -TaskName $task -Confirm:$false -ErrorAction SilentlyContinue
  Write-Host "Backup diario eliminado."
  return
}
$script = Join-Path $PSScriptRoot 'backup.ps1'
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$script`""
$trigger = New-ScheduledTaskTrigger -Daily -At $At
# StartWhenAvailable: si el PC estaba apagado a esa hora, hace el backup en cuanto se enciende.
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries
Register-ScheduledTask -TaskName $task -Action $action -Trigger $trigger -Settings $settings -Description 'Copia diaria de la base de datos de MAXIREPUESTOS' -Force | Out-Null
Write-Host "Listo: backup diario a las $At. Las copias quedan en la carpeta backups (o BACKUP_DIR del .env)."