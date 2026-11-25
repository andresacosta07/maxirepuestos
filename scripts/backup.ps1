# Backup de la base de datos de Maxi Repuestos.
# Uso manual:  powershell -ExecutionPolicy Bypass -File scripts\backup.ps1   (o: npm run backup)
# Se puede agendar a diario con el Programador de tareas de Windows (ver Docs\BACKUP.md).
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

if (-not (Test-Path "$root\.env")) { throw "No se encontró el archivo .env en $root" }

node --env-file=.env scripts/backup.mjs
if ($LASTEXITCODE -ne 0) { throw "El backup falló (código $LASTEXITCODE)" }