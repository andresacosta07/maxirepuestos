# Restaura la base de datos desde una copia de seguridad.
# Uso: powershell -ExecutionPolicy Bypass -File scripts\restore.ps1 -Backup backups\maxirepuestos-2026-11-12T10-00-00.db
# IMPORTANTE: detén la API antes de restaurar.
param(
  [Parameter(Mandatory = $true)][string]$Backup
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$db = Join-Path $root 'data\maxirepuestos.db'

if (-not (Test-Path $Backup)) { throw "No existe el archivo de backup: $Backup" }

# La API debe estar detenida (si responde en el puerto 3000, no seguimos).
$apiUp = $false
try { Invoke-WebRequest -UseBasicParsing http://localhost:3000/api/health -TimeoutSec 2 | Out-Null; $apiUp = $true } catch {}
if ($apiUp) { throw "La API sigue corriendo. Detenla antes de restaurar." }

# Copia de seguridad de lo que hay ahora, por si la restauración fuera un error.
if (Test-Path $db) {
  $safety = "$db.antes-de-restaurar-$(Get-Date -Format 'yyyyMMdd-HHmmss')"
  Copy-Item $db $safety
  Write-Host "Base actual guardada en: $safety"
}

# Quita los archivos auxiliares de SQLite (WAL) para no mezclar estados.
Remove-Item "$db-wal", "$db-shm" -ErrorAction SilentlyContinue
Copy-Item $Backup $db -Force
Write-Host "Restauración completa desde: $Backup"