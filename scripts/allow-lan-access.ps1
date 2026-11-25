# Permite que otros equipos de la MISMA RED (privada) abran MAXIREPUESTOS en este PC.
# Ejecutar UNA VEZ, en PowerShell abierto "como administrador":
#   powershell -ExecutionPolicy Bypass -File scripts\allow-lan-access.ps1
# Para quitar la regla:  ... -Remove
param([switch]$Remove)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$port = 3000
$line = Select-String -Path "$root\.env" -Pattern '^PORT=(\d+)' -ErrorAction SilentlyContinue | Select-Object -First 1
if ($line) { $port = [int]$line.Matches[0].Groups[1].Value }
$name = 'MAXIREPUESTOS (red local)'

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) { throw "Abre PowerShell como administrador (clic derecho > Ejecutar como administrador) y vuelve a intentar." }

if ($Remove) {
  Remove-NetFirewallRule -DisplayName $name -ErrorAction SilentlyContinue
  Write-Host "Regla eliminada."
  return
}
Remove-NetFirewallRule -DisplayName $name -ErrorAction SilentlyContinue
# Solo redes marcadas como "Privada" (casa/taller); nunca redes publicas (cafes, aeropuertos).
New-NetFirewallRule -DisplayName $name -Direction Inbound -Protocol TCP -LocalPort $port -Action Allow -Profile Private | Out-Null
Write-Host "Listo: los equipos de tu red privada ya pueden abrir http://<IP-de-este-PC>:$port"