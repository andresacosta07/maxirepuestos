# Hace que MAXIREPUESTOS arranque solo cuando inicies sesion en este PC (sirve para el PC del taller).
# Ejecutar una vez:  powershell -ExecutionPolicy Bypass -File scripts\install-autostart.ps1
# Para quitarlo:     ... -Remove
param([switch]$Remove)
$ErrorActionPreference = 'Stop'
$task = 'MAXIREPUESTOS servidor'
if ($Remove) {
  Unregister-ScheduledTask -TaskName $task -Confirm:$false -ErrorAction SilentlyContinue
  Write-Host "Inicio automatico eliminado."
  return
}
$bat = Join-Path $PSScriptRoot 'start.bat'
$action = New-ScheduledTaskAction -Execute 'cmd.exe' -Argument "/c `"$bat`"" -WorkingDirectory (Split-Path -Parent $PSScriptRoot)
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero)
Register-ScheduledTask -TaskName $task -Action $action -Trigger $trigger -Settings $settings -Description 'Arranca MAXIREPUESTOS al iniciar sesion' -Force | Out-Null
Write-Host "Listo: MAXIREPUESTOS arrancara solo al iniciar sesion como $env:USERNAME."