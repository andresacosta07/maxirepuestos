# Agenda un backup de la base de datos (Programador de tareas de Windows).
# Ejecutar una vez:  powershell -ExecutionPolicy Bypass -File scripts\schedule-backup.ps1            (todos los días, 11:30 pm)
#                    powershell -ExecutionPolicy Bypass -File scripts\schedule-backup.ps1 -At 08:00pm
#                    ... -At 4:50pm -Days Monday,Tuesday,Wednesday,Thursday,Friday,Saturday   (solo esos días)
# Para quitarlo:     ... -Remove
param([string]$At = '11:30pm', [string[]]$Days = @(), [switch]$Remove)
$ErrorActionPreference = 'Stop'
$task = 'MAXIREPUESTOS backup diario'
if ($Remove) {
  Unregister-ScheduledTask -TaskName $task -Confirm:$false -ErrorAction SilentlyContinue
  Write-Host "Backup diario eliminado."
  return
}
$script = Join-Path $PSScriptRoot 'backup.ps1'
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$script`""
# Con -File, «Monday,Tuesday» llega como un solo texto: se separa por comas.
$Days = @($Days | ForEach-Object { $_ -split ',' } | ForEach-Object { $_.Trim() } | Where-Object { $_ })
$trigger = if ($Days.Count -gt 0) { New-ScheduledTaskTrigger -Weekly -DaysOfWeek $Days -At $At } else { New-ScheduledTaskTrigger -Daily -At $At }
# StartWhenAvailable: si el PC estaba apagado a esa hora, hace el backup en cuanto se enciende.
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries
Register-ScheduledTask -TaskName $task -Action $action -Trigger $trigger -Settings $settings -Description 'Copia diaria de la base de datos de MAXIREPUESTOS' -Force | Out-Null
$when = if ($Days.Count -gt 0) { "los días $($Days -join ', ')" } else { 'todos los días' }
Write-Host "Listo: backup $when a las $At. Las copias quedan en la carpeta backups (o BACKUP_DIR del .env) y, si BACKUP_CLOUD_DIR está en el .env, también en la nube."