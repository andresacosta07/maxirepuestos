# Pendientes — MAXIREPUESTOS

**Actualizado:** 2026-12-01. Cada código (A-1, M-5, B-2…) es un hallazgo de [AUDITORIA.md](AUDITORIA.md), donde están la evidencia, el riesgo y la corrección propuesta. Al corregir uno: marcarlo allí como corregido y quitarlo de aquí.

## Lo que ya está hecho

- **Altos:** A-1 (cambiar de PC sin perder el acceso + `npm run admin:reset-pin`) y A-2 (restaurar por comandos sin perder el `-wal`).
- **Medios:** M-1 (mitigado, riesgo aceptado), M-2 (bloqueo de PIN atómico y progresivo), M-3 (`BACKUP_KEEP`), M-4 (`.gitignore`), M-6 (`start.bat` recompila si el código cambió), M-8 (barra de Ventas), M-9 (registros en `logs\`), M-11 y M-12 (utilidad de la venta y movimientos del cierre en `packages/shared`), M-13 (`applyMovement` solo mueve stock), M-14 (tipos de respuesta compartidos; corrigió un descuadre falso en el cierre del día de pagos del mes).
- Git con un cambio por corrección. Lint, formato, tipos y **628 pruebas** pasan (201 shared, 337 API, 90 web).
- **2026-12-01 (pedidos del dueño, en producción):** «Por pedir» separa lo que se acabó por ventas recientes de los agotados de antes; «Ventas realizadas» muestra con qué se pagó cada venta y lo cobrado por cuenta; **sin saldo no sale plata** (ningún pago, gasto, retiro, traslado ni pago del cierre de mes deja una cuenta en negativo); registro de traslados entre cuentas (pestaña «Traslados» del cierre de caja); filtros de Ventas e Inventario alineados; buscar y agregar repuestos dentro de «Venta actual» sin cerrarla, con filtros de categoría y marca.
- **2026-12-01 (tarde, en producción):** el repuesto se muestra con su nombre (categoría · aplicación) y marca/referencia debajo en ventas, comprobante, historial y tablero; la cantidad de la venta se puede borrar y escribir; **con la caja de hoy cerrada no se registran ventas, abonos ni anulaciones** (un administrador reabre el día); el menú «Pedidos» ya no muestra el número azul de productos sin proveedor.
- **2026-12-02 (en producción):** «Por pedir» con búsqueda y filtros (proveedor, categoría, marca, marcados) en un solo panel con el conteo de marcados, atajos para marcar y un botón «Desplegar / Recoger todo»; los pedidos muestran el repuesto por categoría · aplicación (la solicitud al proveedor conserva marca y referencia y suma la «Descripción»).
- **2026-12-02 (en producción):** nuevo orden del menú (Ventas, Cierre de caja, Pedidos, Cuentas por pagar, Libro fiscal, Historial, Inventario, Tablero, Configuración) y la app abre en Ventas; en el Tablero «Mercancía quieta» ya no se desborda y «Por categoría (a precio de venta)» va debajo de las ventas.
- **2026-12-12 (en producción):** EDITAR POR EXCEL: Inventario › «Descargar para editar en Excel» (con los filtros) y volver a subir; la vista previa muestra qué cambia en cada producto y solo se guarda lo que cambió (no reactiva desactivados ni cambia stock o categoría). 755 pruebas (240 shared, 398 API, 117 web).
- **2026-12-12 (en producción):** el FLETE de un pedido es gasto en la utilidad el día en que queda PAGADA la factura que lo lleva: a crédito al terminar de pagarla; de contado el día en que se pagó el pedido, sin crear otra factura de flete (antes contaba el día de la recepción y en contado creaba una factura aparte). 745 pruebas (236 shared, 392 API, 117 web).
- **2026-12-11 (en producción):** cambiar la categoría de un producto (SKU nuevo de la categoría); LOTES: cada llegada guarda su costo, se vende primero lo más antiguo y el precio lo fija el lote más caro con unidades; al recibir se escribe el precio bruto de la factura, se ve el IVA de cada producto, se anota el flete (gasto del día) y el total cuadra con la factura del proveedor; la ventana de recibir ocupa toda la pantalla. Lint, formato, tipos y **742 pruebas** pasan (236 shared, 389 API, 117 web).
- **En producción con datos reales desde el 2026-12-01.** Cada cambio pasa por el ambiente de pruebas (QA) y la aprobación del dueño antes de producción.

## 1. Antes de usar la app en el taller

- [x] (2026-11-26) Abrir `scripts\start.bat` una vez: compila y aplica las migraciones `20261204000000_progressive_lock` y `20261205000000_cash_entry_immutable_all_columns` (copia previa: `backups\maxirepuestos-2026-11-25T21-08-14-618.db`). Entrar, vender una prueba y revisar que exista `logs\app-AAAA-MM-DD.log`.
- [x] Acceso remoto con Tailscale y firewall solo en redes privadas (2026-11-25; ver [docs/DESPLIEGUE.md](docs/DESPLIEGUE.md) §5).
- [x] (2026-11-26) Guardar una copia del `.env` aparte y en privado: está en Google Drive (carpeta Backups).

## 2. Hallazgos de la auditoría que faltan (en este orden)

> Seguridad, integridad de datos, uso diario y mantenimiento: TERMINADOS (2026-12-01). No queda ningún hallazgo por corregir.

### Mantenimiento
- [x] (2026-12-01) Comentarios viejos en inglés: DECISIÓN DEL DUEÑO, se quedan como están (no se traducen). Los comentarios nuevos sí van en español.
- [x] (2026-12-01) B-19, B-20, B-22: duplicaciones pequeñas y servicios grandes (código ordenado; la app hace lo mismo).
- [x] (2026-12-01) B-26: accesibilidad menor (menú «Más acciones» con flechas, foco dentro de la guía, avisos de error que duran más y se pueden cerrar, pestañas unidas a su panel, ⓘ de 24 px, desactivados legibles). El título de la pestaña ya cambiaba por pantalla (2026-11-28).
- B-29 y B-32 son informativos (cobertura y versiones mayores): se planean aparte.

## 3. Siguientes fases del proyecto

- [x] Base limpia para producción (2026-11-26, `scripts/reset-for-production.mjs`; copia previa `backups/maxirepuestos-2026-11-26T20-15-05-915.db`). Se conservaron usuarios, listas, mecánico, cuentas y configuración de precios y caja.
- [x] (2026-11-30) Cargar el Excel real del inventario (los proveedores deben existir antes; la importación no los crea), crear las facturas fijas (arriendo, energía, agua).
- [x] (2026-12-01) En «Cierre de caja», saldos iniciales reales con fecha de inicio 01/12/2026 (la app no acepta una fecha futura, por eso no se hace el 30).

## 4. Al final (cuando estén el inventario real y los pendientes de la auditoría)

Decisión del usuario (2026-11-25): la instalación definitiva se hace al terminar todo lo anterior. Guía: [docs/DESPLIEGUE.md](docs/DESPLIEGUE.md).

- [x] Arranque automático (2026-11-26): la tarea «MAXIREPUESTOS servidor» abre la app al iniciar sesión el usuario andre. Google Drive también arranca solo.
- [x] Backup agendado (2026-11-26): lunes a sábado 4:50 pm, copia local en la carpeta backups y en Google Drive (maxirepuestosdela24@gmail.com, carpeta Backups, `BACKUP_CLOUD_DIR`). El `.env` está guardado a mano en esa carpeta.
- [x] Wi-Fi «Network2_5G» marcada como Privada (2026-11-26): los equipos de esa red entran por http://192.168.40.53:3000 sin Tailscale. Si el taller usa otra Wi-Fi, marcarla igual.

## Decisiones ya tomadas (no son pendientes)

- **M-1:** el vendedor sigue viendo la utilidad en pesos y % al cambiar un precio (riesgo aceptado; hay límite por minuto y auditoría).
- **M-2:** bloqueo progresivo sí; PIN de 6 dígitos obligatorio para ADMIN, no.
- **A-1:** existe el restablecimiento de emergencia del PIN de administrador, solo en el PC servidor y con la app detenida.
