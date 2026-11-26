# Despliegue: instalar y usar MAXIREPUESTOS

La app es **un solo programa** (la API, que también muestra la web) y **un archivo de base de datos** (`data/maxirepuestos.db`). Por eso basta un computador encendido que la ejecute; los demás equipos solo abren el navegador.

> **Seguridad:** la app pide usuario y PIN, pero un PIN corto es una protección modesta. Úsala dentro de tu red local o de una red privada (Tailscale). **No la expongas a internet** sin HTTPS.

## 1. Instalarla en el PC del taller (el «servidor»)

Requisitos: Windows, [Node.js 22 LTS o superior](https://nodejs.org) y el proyecto copiado en una carpeta (por ejemplo `C:\MaxiRepuestos`).

En PowerShell, dentro de la carpeta del proyecto:

```powershell
npm install                 # una sola vez
copy .env.example .env      # una sola vez; revisa los valores
npm run build               # compila la aplicación
npm run db:deploy -w @maxi/api   # crea la base de datos
npm run db:seed             # una sola vez: categorías y regla de precios iniciales
```

`start.bat` (y `scripts\ensure-env.ps1`) generan solos el `AUTH_SECRET` del `.env`: es el secreto que protege los PIN. **No lo compartas, no lo subas a git y no lo cambies** (si se cambia, nadie podría entrar con su PIN actual y un administrador tendría que restablecerlos). Guarda una copia del `.env` junto con tus respaldos.

Para arrancarla, **doble clic en `scripts\start.bat`**. La ventana muestra las direcciones para abrirla y debe quedar abierta mientras se use. Para detenerla: `Ctrl+C`.

`start.bat` también aplica automáticamente las actualizaciones de la base de datos pendientes y compila la primera vez y cada vez que el código cambia.

### Primer arranque: crear al administrador

La primera vez que abras la app (en el navegador) verás la pantalla **«Bienvenido»**: escribe tu nombre, un usuario (letras minúsculas o números) y un PIN de 4 a 6 números (no sirven 1234 ni 1111). **Hazlo tú, justo al instalar**, antes de que otra persona abra la dirección. Después entra a *Configuración › Usuarios* para crear a los demás:

- **Administrador:** puede todo.
- **Vendedor:** solo entra al módulo de Ventas.

Si alguien olvida su PIN, un administrador se lo restablece en *Configuración › Usuarios › Restablecer PIN*. Tras 5 PIN equivocados seguidos, la cuenta se bloquea 10 minutos; si vuelve a pasar, 30 minutos, y después 60 (al entrar bien vuelve a empezar). El administrador puede desbloquearla restableciendo el PIN. Si **ningún** administrador puede entrar (todos olvidaron el PIN, o cambió el `AUTH_SECRET`), usa el restablecimiento de emergencia en el PC servidor: ver [BACKUP.md](BACKUP.md#emergencia-ningún-administrador-puede-entrar).

## 2. Abrirla desde otros equipos del taller (misma red Wi-Fi o cable)

1. En el PC servidor, `start.bat` imprime algo como `http://192.168.1.20:3000`.
2. Desde el celular u otro PC conectado a la misma red, abre esa dirección en el navegador.
3. Si no abre, es el firewall de Windows. Ejecuta **una vez** PowerShell **como administrador** y corre:
   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\allow-lan-access.ps1
   ```
   Solo abre el puerto en redes marcadas como **Privada** (casa/taller), nunca en redes públicas. Para quitarlo: agrega `-Remove`.

Consejo: en el router, reserva una IP fija para el PC servidor (o pide a quien administre la red que lo haga) para que la dirección no cambie.

## 3. Que arranque sola al encender el PC

```powershell
powershell -ExecutionPolicy Bypass -File scripts\install-autostart.ps1
```
La app arranca cuando se inicia sesión en ese usuario de Windows. Para quitarlo: agrega `-Remove`.

## 4. Backup diario automático

```powershell
powershell -ExecutionPolicy Bypass -File scripts\schedule-backup.ps1          # todos los días 11:30 pm
powershell -ExecutionPolicy Bypass -File scripts\schedule-backup.ps1 -At 08:00pm
```
Si el PC estaba apagado a esa hora, el backup se hace al encenderlo. Más detalle (carpeta de destino, restaurar) en [BACKUP.md](BACKUP.md). **Recomendado:** apunta `BACKUP_DIR` del `.env` a una carpeta sincronizada (OneDrive, Google Drive) o a otro disco, para no perder datos si el PC se daña.

## 5. Verla desde tu casa (sin exponerla a internet)

Usa **Tailscale** (gratis para uso personal): una red privada entre tus dispositivos.
1. Instala Tailscale en el PC del taller y en el equipo (PC o celular) desde donde quieras entrar, con la misma cuenta.
2. Desde casa abre `http://<IP-de-Tailscale-del-PC-del-taller>:3000` (Tailscale la muestra).

Nadie más puede entrar, porque la app nunca queda publicada en internet.

Firewall: Windows marca la red de Tailscale como **Privada**, así que basta `scripts\allow-lan-access.ps1` (abre el puerto solo en redes privadas). Si al arrancar la app por primera vez Windows preguntó y se aceptó «Node.js» en redes **públicas**, desactiva esa regla (Firewall de Windows › Reglas de entrada › «Node.js JavaScript Runtime», perfil Público › Deshabilitar): con ella la app queda abierta en cualquier Wi-Fi público. En el PC de desarrollo quedó así el 2026-11-25 (IP de Tailscale del PC: 100.75.88.22; nombre: `andres`). La IP de Tailscale es fija mientras el PC siga en la misma cuenta de Tailscale; si se cambia de cuenta, cambia (se consulta con el ícono de Tailscale o `tailscale ip -4`).

## 6. Actualizar a una versión nueva

1. Haz un backup: `npm run backup`.
2. Detén la app (`Ctrl+C`), copia/actualiza los archivos del proyecto y ejecuta `npm install` si cambiaron dependencias.
3. Ejecuta `npm test` (todo debe pasar) y luego `scripts\start.bat`: **detecta solo que el código cambió y vuelve a compilar** (compara el contenido de los archivos con el de la última compilación, así que también sirve si copiaste los archivos desde otro PC), aplica las migraciones y arranca.

## Si algo falla: los registros

Todo lo que la app muestra en la ventana de `start.bat` queda guardado también en `logs\app-AAAA-MM-DD.log` (un archivo por día, se conservan 30 días), aunque cierres la ventana o se reinicie el PC. Cada error inesperado deja una línea con la hora, la acción (por ejemplo `POST /api/sales`), quién la hizo y qué falló, sin datos de clientes. Si algo no funciona, abre el archivo del día y comparte esas líneas.

## 7. Mover la app a otro PC

1. En el PC viejo: `npm run backup` y copia el proyecto (sin `node_modules`), el archivo de `backups\` **y el archivo `.env`**.
2. En el PC nuevo: instala Node, copia el proyecto, `npm install`, **pega el `.env` del PC viejo en la carpeta del proyecto** (NO lo crees desde `.env.example`: su `AUTH_SECRET` es el que hace funcionar los PIN) y `npm run build`.
3. Restaura el backup con la app detenida: `powershell -ExecutionPolicy Bypass -File scripts\restore.ps1 -Backup backups\<archivo>.db`.
4. Arranca con `scripts\start.bat`. Deja **un solo** PC como principal para no tener dos bases distintas.

Si perdiste el `.env` del PC viejo, la información no se pierde, pero los PIN dejan de funcionar: arranca una vez con `start.bat` (crea un secreto nuevo), detenla y usa `npm run admin:reset-pin -- <usuario>` (ver [BACKUP.md](BACKUP.md#emergencia-ningún-administrador-puede-entrar)); luego restablece el PIN de los demás en *Configuración › Usuarios*.

## 8. Nube (más adelante)

Solo tiene sentido cuando existan usuarios y contraseñas. Requiere un servidor pequeño con **disco persistente** (SQLite es un archivo), HTTPS y backups automáticos; cuesta del orden de 4 a 6 USD al mes (verifica precios actuales). Los planes «gratis» que borran el disco al reiniciar **perderían la base de datos**.

## Configuración (`.env`)

| Variable | Para qué |
|---|---|
| `AUTH_SECRET` | Secreto que protege los PIN y las sesiones. Lo crea `start.bat` la primera vez. **No lo cambies ni lo compartas; guárdalo con tus copias.** Si cambia, nadie entra con su PIN (ver la emergencia en BACKUP.md). |
| `PORT` | Puerto de la app (por defecto 3000). |
| `DATABASE_URL` | Ruta de la base de datos SQLite. |
| `CORS_ORIGINS` | Orígenes EXTRA que pueden usar la API con la sesión. **Déjalo vacío**: la web y la API comparten dirección y `npm run dev` usa un proxy. |
| `BACKUP_DIR` / `BACKUP_KEEP` | Carpeta de los backups y cuántas copias automáticas conservar (entero desde 1; 30 por defecto o si el valor no es válido). |
| `WEB_DIST` | Carpeta de la web compilada (por defecto `apps/web/dist`). |
| `TZ` | Zona horaria (`America/Bogota`). |
| `THROTTLE_LIMIT` | (Opcional) Peticiones por minuto por dirección; 120 por defecto. |
| `AUTH_THROTTLE_LIMIT` | (Opcional) Intentos de acceso por minuto por dirección; por defecto 10 en el inicio de sesión y 5 en la creación del primer administrador. |
| `LOGO_PATH` | (Opcional) Imagen del logo para el comprobante en PDF; por defecto `apps/web/public/logo-horizontal-color.png`. |
| `API_URL` / `WEB_PORT` | Solo para `npm run dev` (desarrollo): a qué API apunta la web y en qué puerto corre. |

**Si un valor está mal escrito** (por ejemplo `THROTTLE_LIMIT=abc` o `PORT=70000`), la app **no arranca** y la ventana de `start.bat` (y `logs\\`) dice cuál variable revisar y qué valor espera. Una variable vacía (`VARIABLE=`) es lo mismo que no ponerla.