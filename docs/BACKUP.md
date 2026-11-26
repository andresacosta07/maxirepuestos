# Backups de Maxi Repuestos

La base de datos es un solo archivo: `data/maxirepuestos.db`.

## Desde la app (lo más fácil)
**Configuración › Copias de seguridad** (solo administradores):
- **Crear copia ahora**: copia completa en segundos, aunque la app esté en uso. Hazla antes de cargar un Excel, de cambios grandes o de cerrar el mes. Las copias manuales nunca se borran solas.
- **Descargar**: baja el archivo para guardarlo en una USB o en la nube (fuera de este PC).
- **Restaurar**: escribe RESTAURAR para confirmar. Se pierde lo registrado después de la fecha de la copia; antes se guarda sola una copia «Antes de restaurar» (para deshacerlo, restaura esa). La app se reinicia sola y todos vuelven a iniciar sesión. Solo funciona si el sistema se inició con `scripts\start.bat` (o `npm run start`).

## Revisar que la información esté bien
En la misma pantalla, **Revisar ahora** comprueba (sin cambiar nada): que el archivo esté sano, que nada apunte a datos que no existen, que el stock de cada producto cuadre con su kardex, que no haya stock negativo, que cada venta y cada factura sumen bien, que las reglas de protección estén activas y que haya copias recientes y fuera del disco. Hazlo una vez por semana o antes de cerrar el mes.

Cómo está protegida la información (sin que tengas que hacer nada):
- Cada cambio se guarda en el disco al confirmarse (modo WAL + escritura completa): un corte de luz no daña el archivo ni pierde una venta ya registrada.
- Todo lo que cambia el stock, el dinero o los precios ocurre en una sola transacción: o se guarda completo o no se guarda nada.
- El kardex, la auditoría y el historial de precios no se pueden borrar ni editar (reglas en la base de datos); las ventas y facturas no se borran, se anulan.
- Cada copia, manual o automática, se revisa apenas se crea; si la automática sale mal, se borra, no se borra ninguna copia vieja y la tarea programada queda marcada con error.

## Hacer un backup ahora (por comandos)
```powershell
npm run backup
```
Crea `backups\maxirepuestos-AAAA-MM-DDTHH-MM-SS.db` y conserva las últimas 30 copias AUTOMÁTICAS
(cambia el número con `BACKUP_KEEP` en `.env`, un número entero desde 1; si el valor no es válido avisa y conserva 30. Nunca borra la copia que acaba de crear, y las manuales y las «antes de restaurar» no se borran).

## Cambiar dónde se guardan
En `.env` define `BACKUP_DIR`, por ejemplo una carpeta de un disco externo o sincronizada con la nube:
```
BACKUP_DIR=D:\Respaldos\MaxiRepuestos
```
Recomendación: guarda las copias en un disco DISTINTO al del equipo, o en una carpeta sincronizada.

## Copia también en la nube (Google Drive)
Con **Google Drive para escritorio** instalado y con la sesión iniciada, Drive aparece como una unidad del PC (p. ej. `G:\Mi unidad`). En `.env`:
```
BACKUP_CLOUD_DIR=G:\Mi unidad\Backups
```
Cada backup programado deja allí una copia (además de la local) y conserva en la nube las mismas `BACKUP_KEEP` copias automáticas. Si Drive no está abierto, la copia local se hace igual y la tarea queda marcada con error.
El archivo `.env` (la llave de los PIN) **no** se sube solo: guarda una copia a mano, una sola vez, en un lugar privado (por ejemplo la misma carpeta de Drive). Para recuperar todo en otro PC: el programa desde GitHub + la última copia + el `.env` (ver DESPLIEGUE.md §7).

## Agendar un backup diario (Programador de tareas de Windows)
Lo más simple: `powershell -ExecutionPolicy Bypass -File scripts\schedule-backup.ps1` (agrega `-At 08:00pm` para cambiar la hora, `-Days Monday,Tuesday,Wednesday,Thursday,Friday,Saturday` para elegir los días y `-Remove` para quitarlo).
O a mano, ejecutando una sola vez en PowerShell:
```powershell
$accion = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-ExecutionPolicy Bypass -File `"C:\Users\andre\Documents\Desarrollos\App_Maxirepuesto\scripts\backup.ps1`""
$disparador = New-ScheduledTaskTrigger -Daily -At 11:30pm
Register-ScheduledTask -TaskName "MaxiRepuestos Backup" -Action $accion -Trigger $disparador
```
Para quitarlo: `Unregister-ScheduledTask -TaskName "MaxiRepuestos Backup" -Confirm:$false`

## Restaurar por comandos (si la app no arranca)
1. Detén la app (`Ctrl+C` en la ventana de `start.bat`). Si sigue encendida, el comando no hace nada.
2. En PowerShell, dentro de la carpeta del proyecto, ejecuta:
```powershell
powershell -ExecutionPolicy Bypass -File scripts\restore.ps1 -Backup backups\maxirepuestos-AAAA-MM-DDTHH-MM-SS.db
```
3. Inicia la app con **`scripts\start.bat`** (aplica las actualizaciones de la base si la copia es de una versión anterior) y vuelve a iniciar sesión.

Antes de cambiar nada, el comando revisa que la copia esté sana y sea de MAXIREPUESTOS, y guarda lo que había en una copia «antes de restaurar» en la carpeta de copias (aparece en *Configuración › Copias de seguridad*, así que se puede deshacer). Esa copia incluye **también lo último registrado** que SQLite aún tenía en el archivo `maxirepuestos.db-wal`. Si la base actual está tan dañada que no se puede leer, guarda sus archivos tal cual en una carpeta `...-antes-de-restaurar-archivos`. La base y el puerto se leen del `.env`.

## Probar que el backup sirve
Haz un backup, restáuralo (con la API detenida), inicia la app y comprueba que ves tus productos. Un backup que nunca se probó no es un backup.

## Importante: guarda también el archivo .env
Los PIN de los usuarios solo funcionan con el `AUTH_SECRET` que está en `.env` (no en la base de datos ni en las copias). Si restauras un backup en otro PC, copia también ese `.env`; con otro secreto nadie podría entrar con su PIN actual. Guarda una copia del `.env` en un lugar privado (USB, nube personal) junto con tus copias, **nunca** en un sitio público ni en git (git ya lo ignora).

## Emergencia: ningún administrador puede entrar
Sirve si todos los administradores olvidaron su PIN, o si se perdió el `.env` y se creó un `AUTH_SECRET` nuevo. Se hace **en el PC servidor**:
1. Detén la app (`Ctrl+C` en la ventana de `start.bat`). Con la app encendida el comando no hace nada.
2. En PowerShell, dentro de la carpeta del proyecto: `npm run admin:reset-pin` muestra los administradores activos.
3. `npm run admin:reset-pin -- <usuario>` (por ejemplo `npm run admin:reset-pin -- andres`) muestra un **PIN temporal** de 6 números.
4. Arranca con `scripts\start.bat`, entra con ese usuario y ese PIN, y cámbialo enseguida con **«Cambiar mi PIN»**. Si los demás tampoco pueden entrar, restablece su PIN en *Configuración › Usuarios*.

El cambio queda en la auditoría (sin el PIN) y cierra las sesiones abiertas de ese usuario. Solo funciona con administradores activos.
