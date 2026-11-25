# Prepara el archivo .env: lo crea desde .env.example si falta y genera el AUTH_SECRET (el secreto que protege los PIN y las sesiones).
# Lo ejecuta scripts\start.bat automaticamente; es seguro correrlo varias veces (no cambia un secreto que ya existe).
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$env_file = Join-Path $root '.env'
$example = Join-Path $root '.env.example'

if (-not (Test-Path $env_file)) {
  if (-not (Test-Path $example)) { throw "No existe .env ni .env.example en $root" }
  Copy-Item $example $env_file
  Write-Host "Se creo .env a partir de .env.example"
}

$text = [IO.File]::ReadAllText($env_file, [Text.Encoding]::UTF8)
if ($text -match '(?m)^AUTH_SECRET=(.{32,})\s*$') { return }

$bytes = New-Object byte[] 32
[Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
$secret = -join ($bytes | ForEach-Object { $_.ToString('x2') })

if ($text -match '(?m)^AUTH_SECRET=.*$') {
  $text = [regex]::Replace($text, '(?m)^AUTH_SECRET=.*$', "AUTH_SECRET=$secret")
} else {
  $text = $text.TrimEnd() + "`r`nAUTH_SECRET=$secret`r`n"
}
[IO.File]::WriteAllText($env_file, $text, (New-Object Text.UTF8Encoding($false)))
Write-Host "Se genero un AUTH_SECRET nuevo en .env. No lo compartas ni lo cambies: si lo cambias, nadie podra entrar con su PIN actual."
Write-Host ""
Write-Host "IMPORTANTE si la base de datos viene de OTRO PC (mudanza o restauracion):" -ForegroundColor Yellow
Write-Host "  con este secreto nuevo los PIN de siempre NO van a funcionar. Lo correcto es cerrar esta ventana," -ForegroundColor Yellow
Write-Host "  copiar aqui el archivo .env del PC anterior y volver a arrancar." -ForegroundColor Yellow
Write-Host "  Si ya no tienes ese .env: npm run admin:reset-pin -- <usuario>   (ver docs\BACKUP.md)" -ForegroundColor Yellow
Write-Host ""