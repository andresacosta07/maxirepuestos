@echo off
rem Arranca MAXIREPUESTOS en modo produccion: una sola ventana, un solo puerto (API + web).
rem Uso: doble clic en este archivo (o ejecutarlo desde una terminal).
setlocal
cd /d "%~dp0.."
title MAXIREPUESTOS - servidor

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0ensure-env.ps1"
if errorlevel 1 (
  echo [ERROR] No se pudo preparar el archivo .env.
  pause
  exit /b 1
)

rem Compila si falta la version compilada o si el codigo cambio desde la ultima compilacion (por ejemplo tras actualizar).
node scripts\build-check.mjs
if errorlevel 1 goto :build
goto :migrate

:build
echo Compilando la aplicacion (la primera vez o porque el codigo cambio; tarda un par de minutos)...
call npm run build
if errorlevel 1 goto :error

:migrate
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0show-addresses.ps1"
echo.
echo NO CIERRES esta ventana mientras se use la aplicacion. Para detenerla: Ctrl+C.
echo.
rem serve.mjs aplica las actualizaciones de la base, arranca la app y la vuelve a arrancar sola despues de restaurar una copia.
node --env-file=.env scripts\serve.mjs
if errorlevel 1 goto :error
echo.
echo La aplicacion se detuvo.
pause
exit /b 0

:error
echo.
echo [ERROR] Algo fallo. Lee los mensajes de arriba. Si no entiendes el error, copialo y consultalo.
pause
exit /b 1