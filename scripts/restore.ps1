# Restaura la base de datos desde una copia de seguridad, con la app DETENIDA (por si la app no arranca).
# Lo normal es restaurar desde la app: Configuracion > Copias de seguridad.
# Uso: powershell -ExecutionPolicy Bypass -File scripts\restore.ps1 -Backup backups\maxirepuestos-2026-11-12T10-00-00.db
# Lee la base y el puerto del .env, revisa que la copia este sana, guarda antes lo que hay (incluidas las ultimas ventas
# que SQLite aun tiene en el archivo -wal) y solo entonces pone la copia. El trabajo lo hace apps\api\src\cli\restore-backup.ts.
param(
  [Parameter(Mandatory = $true)][string]$Backup
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $root '.env'
$tsx = Join-Path $root 'node_modules\.bin\tsx.cmd'

if (-not (Test-Path -LiteralPath $Backup)) { throw "No existe el archivo de backup: $Backup" }
if (-not (Test-Path -LiteralPath $envFile)) {
  throw "Falta el archivo .env en $root. Copia el .env del PC anterior (o ejecuta scripts\start.bat una vez y detenla) y vuelve a intentar."
}
if (-not (Test-Path -LiteralPath $tsx)) { throw "Faltan las dependencias: ejecuta 'npm install' en $root y vuelve a intentar." }

$source = (Resolve-Path -LiteralPath $Backup).Path
& $tsx "--env-file=$envFile" (Join-Path $root 'apps\api\src\cli\restore-backup.ts') $source
exit $LASTEXITCODE
