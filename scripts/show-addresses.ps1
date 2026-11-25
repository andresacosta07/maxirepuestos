# Muestra las direcciones para abrir MAXIREPUESTOS desde este PC y desde otros equipos de la red.
$root = Split-Path -Parent $PSScriptRoot
$port = 3000
$line = Select-String -Path "$root\.env" -Pattern '^PORT=(\d+)' -ErrorAction SilentlyContinue | Select-Object -First 1
if ($line) { $port = $line.Matches[0].Groups[1].Value }

Write-Host "Abre la aplicacion en:"
Write-Host "  En este PC:      http://localhost:$port"
Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
  Where-Object { $_.IPAddress -notmatch '^(127\.|169\.254\.)' } |
  ForEach-Object { Write-Host "  Desde otro equipo de la misma red:  http://$($_.IPAddress):$port" }
Write-Host "(Si otro equipo no abre la pagina, ejecuta una vez scripts\allow-lan-access.ps1 como administrador.)"