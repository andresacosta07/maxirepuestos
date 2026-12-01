# Auditoría completa — MAXIREPUESTOS

**Fecha:** 2026-11-25 · **Alcance:** todo el repositorio (apps/api, apps/web, packages/shared, scripts, docs, migraciones, configuración). **No se modificó ningún archivo del proyecto** para hacerla (solo se creó este informe).

## Cómo se hizo

1. Mapa del proyecto: npm workspaces · `apps/api` NestJS 11 + Prisma 6 + SQLite (entrada `apps/api/src/main.ts`, prefijo `/api`, sirve también la web compilada) · `apps/web` React 18 + Vite 6 + Tailwind 4 + TanStack Query 5 (enrutado propio por hash) · `packages/shared` Zod 4 + reglas de negocio · lanzador `scripts/serve.mjs` / `start.bat`. Autenticación por sesiones en BD + cookie HttpOnly/SameSite=Strict + PIN con bcrypt(HMAC(AUTH_SECRET)), `AuthGuard` global que deniega por defecto.
2. Seis revisiones en paralelo (seguridad, código muerto, rutas, arquitectura, interfaz, calidad), con herramientas: `npm audit`, `eslint`, `prettier --check`, `tsc --noEmit` ×3, `npm test`, `knip`, `npm outdated`, `vite build` a carpeta temporal, cálculo de contrastes WCAG y aplicación de las 15 migraciones a una base temporal para contar los triggers.
3. Los hallazgos de severidad Alta y Media de seguridad/datos se **volvieron a comprobar leyendo el código** antes de escribir este informe.

**Etiquetas:** **VERIFICADO** = comprobado con una herramienta o leyendo el código exacto citado. **SOSPECHA** = razonable por el código, pero no se reprodujo (se dice qué falta para confirmarlo).

## Resumen

| Severidad | Cantidad | Temas |
|---|---|---|
| Crítica | **0** | — |
| Alta | **2** | Cambio de PC deja a todos sin entrar; `restore.ps1` puede perder las últimas ventas |
| Media | **21** | Costo visible para el vendedor vía API, bloqueo de PIN saltable, copias borrables por config, `.gitignore` antes de GitHub, datos desactualizados entre pantallas, botón de cobrar tapado, sin log de errores, lógica de dinero duplicada, contraste y accesibilidad… |
| Baja | ~35 | Dependencias de desarrollo, duplicaciones pequeñas, documentación desactualizada, detalles de accesibilidad |

**Lo esencial está sano:** no hay inyección SQL, el control de acceso por rol es correcto en las 96 rutas, el stock solo cambia por el kardex dentro de transacciones, la auditoría es append-only, las 15 migraciones conservan los 31 triggers esperados, y lint, formato, tipos y **448 pruebas pasan**. Los riesgos reales están en **operar** el sistema (cambiar de PC, restaurar, actualizar, configurar) más que en el código del día a día.

## Resultado de las herramientas

| Herramienta | Resultado |
|---|---|
| `npm run lint` | ✅ 0 problemas |
| `npm run format:check` | ✅ todo con estilo Prettier |
| `tsc --noEmit` (api, web, shared) | ✅ sin errores |
| `npm test` | ✅ shared 146 · api 261 · web 41 = **448 pruebas, 0 fallos** |
| Cobertura | No medida: `@vitest/coverage-v8` no está instalado (no se instaló). Estimación por módulos en B-29 |
| Triggers tras las 15 migraciones | ✅ 31 triggers, `foreign_key_check` vacío |
| `knip` (código muerto) | 8 exports de shared sin uso; ninguna dependencia, endpoint, script ni componente sobrante |
| `npm audit` | 23 avisos (2 críticos, 8 altos, 12 moderados, 1 bajo). **En producción solo 6**: Prisma CLI (riesgo ya aceptado en CLAUDE.md) y `exceljs → uuid` (moderado, no explotable aquí) |
| Bundle web | ≈ 691 kB JS (≈ 208 kB gzip) + 54 kB CSS; pantallas cargadas bajo demanda; el vendedor baja ≈ 135 kB gzip |

---

## ALTA

### A-1 · Seguir la guía para cambiar de PC deja a todos sin poder entrar — VERIFICADO

> **Estado: CORREGIDO (2026-11-25).** Guía §7 y tabla de variables corregidas; aviso en `ensure-env.ps1` al crear un secreto nuevo; aviso en Configuración › Copias de seguridad; `npm run admin:reset-pin -- <usuario>` (`apps/api/src/auth/emergency-pin.ts`, `src/cli/reset-admin-pin.ts`) con 5 pruebas en `apps/api/test/emergency-pin.test.ts`. Detecta la app encendida comprobando el puerto (no la respuesta).
- **Dónde:** `docs/DESPLIEGUE.md:81` («`copy .env.example .env`» en el PC nuevo); `scripts/ensure-env.ps1` genera entonces un `AUTH_SECRET` nuevo.
- **Evidencia:** los PIN se guardan como bcrypt(HMAC(AUTH_SECRET, PIN)). Con otro secreto ningún PIN coincide; la pantalla «Bienvenido» no aparece porque ya hay usuarios, y no existe ningún script de recuperación. `docs/BACKUP.md:56` sí dice copiar el `.env`: las dos guías se contradicen. Las copias de la app no incluyen el `.env`.
- **Riesgo:** el día que se cambie el PC (o se dañe el disco sin copia aparte del `.env`), los datos están, pero nadie puede entrar y se necesita intervención técnica.
- **Corrección:** en DESPLIEGUE §7 cambiar el paso por «copia el `.env` del PC viejo»; añadir `AUTH_SECRET` a la tabla de variables; crear `scripts/reset-admin-pin` (solo local, con la app detenida) como salida de emergencia; recordar en Configuración › Copias de seguridad que el `.env` se guarda aparte.

### A-2 · `restore.ps1` puede perder las últimas ventas y tiene ruta y puerto fijos — VERIFICADO (código) · la pérdida depende de que haya un `-wal` sin consolidar

> **Estado: CORREGIDO (2026-11-25).** `restore.ps1` delega en `apps/api/src/cli/restore-backup.ts` → `restoreOffline` (`apps/api/src/backups/offline-restore.ts`): lee `DATABASE_URL`/`PORT`/`BACKUP_DIR` del `.env`; se niega si algo escucha en el puerto o hay una restauración pendiente; revisa la copia; guarda la base actual con `VACUUM INTO` sobre una copia de trabajo (incluye el `-wal`; nunca abre los archivos originales) o, si está dañada, sus archivos intactos en una carpeta; solo entonces pone la copia. 4 pruebas en `apps/api/test/offline-restore.test.ts` (una reproduce la venta que solo está en el `-wal`) + prueba de punta a punta en carpeta temporal. Guía corregida a `start.bat`.
- **Dónde:** `scripts/restore.ps1:9` (ruta fija `data\maxirepuestos.db`, ignora `DATABASE_URL`), `:15` (comprueba solo `localhost:3000`, ignora `PORT`), `:19-27` (copia de seguridad solo del `.db`, luego **borra** `-wal`).
- **Evidencia:** SQLite en modo WAL guarda lo último confirmado en el `-wal` hasta que hace checkpoint; la API no cierra Prisma de forma ordenada al cerrar la ventana. El script copia el `.db` sin el `-wal` como «antes de restaurar» y después borra el `-wal`.
- **Riesgo:** si la restauración fue un error, la copia «antes de restaurar» no tiene las últimas ventas y esas ventas se pierden para siempre. Con otro `PORT`, el script cree que la API está detenida y restaura con la app abierta. Además `docs/BACKUP.md` (paso 3) indica arrancar con `npm run dev`, que no aplica migraciones ni sirve la web compilada.
- **Corrección:** leer `DATABASE_URL` y `PORT` del `.env`; hacer la copia previa con `VACUUM INTO` (o copiar también `-wal`/`-shm`); no borrar un `-wal` existente sin checkpoint; corregir la guía a `scripts\start.bat`. (La restauración **desde la app** sí lo hace bien vía `serve.mjs`.)

---

## MEDIA

### M-1 · `POST /sales/price-check` le da al vendedor el costo exacto de cualquier producto — VERIFICADO

> **Estado: MITIGADO (2026-11-25), riesgo aceptado por el dueño.** Decidió que el vendedor siga viendo la utilidad en pesos y %. Se agregó un límite propio (60 consultas por minuto por dirección) y cada consulta del vendedor queda en la auditoría (`PRICE_CHECK`, sin costo ni utilidad). 3 pruebas en `apps/api/test/price-check-guard.test.ts`.
- **Dónde:** `apps/api/src/sales/sales.service.ts:60-70` (ruta abierta al vendedor en `sales.controller.ts:39`).
- **Evidencia:** devuelve `profitAmount = unitPrice − costWithIva` para cualquier `productId` activo; `costo = precio − profitAmount`.
- **Riesgo:** el «solo mientras edita el precio» lo impone la pantalla, no la API. Con su sesión, un vendedor puede recorrer `/catalog/products` y consultar price-check producto por producto (límite general 120/min): obtiene el costo de todo el inventario en minutos. Contradice la regla principal de CLAUDE.md («el vendedor nunca ve el costo»), aunque la excepción fue aprobada.
- **Corrección (decisión del dueño):** devolver solo `allowed` y un % redondeado o un rango (nunca pesos exactos); límite propio (`@Throttle`, p. ej. 20/min); auditar las consultas del vendedor o aceptarlas solo para productos en una venta en curso.

### M-2 · El bloqueo tras 5 PIN fallidos se puede saltar con peticiones simultáneas, y permite bloquear al administrador a voluntad — VERIFICADO (lectura de código; no se ejecutó el ataque)

> **Estado: CORREGIDO (2026-11-25).** Contadores con `updateMany` atómicos (condición en el WHERE): una ráfaga de 12 intentos simultáneos bloquea exactamente una vez (antes nunca bloqueaba) y un PIN correcto que llega con la cuenta ya bloqueada se rechaza. Bloqueo progresivo 10/30/60 min (decisión del dueño; `User.lockLevel`, migración `20261204000000_progressive_lock`). El bloqueo intencional del ADMIN por otra persona sigue siendo posible, pero ahora es más costoso; el PIN de 6 dígitos para ADMIN se descartó. 5 pruebas nuevas.
- **Dónde:** `apps/api/src/auth/auth.service.ts:69-89`.
- **Evidencia:** se lee `failedLogins`, se verifica el PIN con bcrypt (decenas de ms) y se escribe un valor fijo `failedLogins: failed` (no un incremento atómico). N peticiones simultáneas leen el mismo valor y el contador sube 1 por ráfaga. No hay prueba de concurrencia del bloqueo en `apps/api/test/auth.test.ts`.
- **Riesgo:** con ráfagas de 10 (el límite por IP/min) salen ~50 intentos por ciclo en vez de 5: un PIN de 4 dígitos cae en uno o dos días en vez de semanas. El atacante realista es alguien de dentro que conoce el usuario del ADMIN. Además cualquiera en la LAN puede dejar al ADMIN bloqueado 10 min indefinidamente.
- **Corrección:** incremento atómico (`updateMany … { failedLogins: { increment: 1 } }` y releer) antes de verificar; bloqueo progresivo; PIN de 6 dígitos para ADMIN; prueba con `Promise.all` de N intentos fallidos.

### M-3 · Un `BACKUP_KEEP` vacío, 0 o mal escrito borra todas las copias automáticas — VERIFICADO

> **Estado: CORREGIDO (2026-11-25).** `parseBackupKeep` / `autoBackupsToDelete` en `packages/shared/src/backups.ts` con pruebas: un valor inválido avisa y conserva 30; nunca se borra la copia recién creada. De paso: las copias automáticas llevan milisegundos (`backupFileName`), porque dos en el mismo segundo fallaban.
- **Dónde:** `scripts/backup.mjs:10` (`Number(process.env.BACKUP_KEEP ?? 30)`) y `:40` (`backups.slice(KEEP_LAST)`).
- **Evidencia:** `Number('abc')` = NaN y `Number('')` = 0; `slice(NaN)` y `slice(0)` devuelven toda la lista → se borran todas, incluida la que se acaba de crear.
- **Riesgo:** un error de tipeo en `.env` elimina silenciosamente todo el historial de copias automáticas.
- **Corrección:** validar entero ≥ 1 (si no, usar 30 y avisar) y no borrar nunca la copia recién creada. Igual para `THROTTLE_LIMIT`/`AUTH_THROTTLE_LIMIT` (ver M-18).

### M-4 · `.gitignore` no excluye el Excel real ni la configuración local, justo antes de la fase GitHub — VERIFICADO

> **Estado: CORREGIDO (2026-11-25)** al crear el repositorio Git. Además se encontró que la regla `backups/` (sin barra inicial) excluía también el código de `apps/api/src/backups`: ahora `/data/`, `/backups/` y `/logs/` solo aplican en la raíz. Las migraciones van con `-text` en `.gitattributes` (Prisma guarda su checksum). Verificado con un clon limpio que compila.
- **Dónde:** `.gitignore` (16 líneas; solo ignora `Docs/~$*`). Quedarían versionados `docs/INVENTARIO MAXIREPUESTOS.xlsm` (413 KB, inventario real con costos y proveedores), `.claude/settings.local.json` y `.vscode/`.
- **Riesgo:** al primer `git add .` + `push` (peor si el repositorio es público) se publican costos y proveedores del negocio.
- **Corrección:** añadir `docs/*.xls*`, `.claude/settings.local.json`, `.vscode/`, `*.db-wal`, `*.db-shm`; revisar `git status` antes del primer commit.

### M-5 · El trigger `CashEntry_immutable` no protege todas las columnas — VERIFICADO

> **Estado: CORREGIDO (2026-11-26).** Migración `20261205000000_cash_entry_immutable_all_columns`: todas las columnas quedan congeladas salvo las tres de anulación, que solo pasan de vacías a llenas una vez (no se «des-anula» ni se cambia el motivo). Prueba nueva en `cash.test.ts` (Prisma reporta el rechazo como P2003). Aplicada sin problemas a una copia de la base real.
- **Dónde:** `apps/api/prisma/migrations/20261127000000_cash_close/migration.sql` (`WHEN NEW.amount <> OLD.amount OR … day … accountId … type`).
- **Riesgo:** a nivel de base se puede «des-anular» un movimiento (`voidedAt` → NULL) o cambiar `saleId`, `payableId`, `source`, `groupId`, `createdById`. El servicio no lo hace, pero la base no lo impide, al contrario de lo que promete la regla «solo se anula».
- **Corrección:** migración nueva que amplíe el `WHEN` (incluyendo `OLD.voidedAt IS NOT NULL` y comparaciones con `IS NOT` para los NULL) + prueba.

### M-6 · Después de actualizar el código, `start.bat` sigue usando la compilación vieja — VERIFICADO

> **Estado: CORREGIDO (2026-11-25).** `scripts/build-check.mjs` compara una huella del contenido de los fuentes con `apps/api/dist/build-hash.txt` (último paso de `npm run build`); `start.bat` compila si cambió. Probado: sin huella → compila; recién compilado → al día; con un archivo cambiado → compila.
- **Dónde:** `scripts/start.bat` (solo compila si falta `apps\web\dist\index.html` o `apps\api\dist\main.js`), mientras `serve.mjs` sí aplica las migraciones nuevas.
- **Riesgo:** base con esquema nuevo + código viejo. Si una migración añade una columna obligatoria, ventas o cierres fallan con errores genéricos.
- **Corrección:** compilar cuando el código sea más nuevo que `dist` (marca de versión) o documentar «actualizar = `npm run build` y luego `start.bat`» de forma visible.

### M-7 · Varias acciones no refrescan otras pantallas (incluido el cierre de caja) — VERIFICADO (invalidaciones) · impacto en el cierre: SOSPECHA

> **Estado: CORREGIDO (2026-11-26).** `lib/refresh.ts`: una sola lista `BUSINESS_KEYS` y `refreshBusinessData`, usada por todas las acciones (inventario, pedidos, ventas, abonos, anulaciones, caja, cuentas por pagar). La caja se actualiza sola cada 30 s y al volver a la ventana, y se vuelve a pedir al presionar «Cerrar el día» / «Cerrar el mes». Prueba `refresh.test.ts`: toda consulta de la web debe estar en la lista del negocio o en la de configuración.
- **Dónde:** `apps/web/src/features/sales/salesQueries.ts:44-53` (crear venta solo refresca stock y productos), `:172-178` (abonos/anulación), `apps/web/src/lib/queries.ts:77-81` (`refreshStockData`), `apps/web/src/main.tsx:19,24` (`staleTime 15 s`, `refetchOnWindowFocus: false`), `features/cash/cashQueries.ts:144-145` (sin recarga periódica).
- **Evidencia:** vender no refresca `['sales']`, `['suggestions']` (número del menú Pedidos) ni `['cash']`; recibir un pedido crea una factura de proveedor en el servidor pero no refresca `['payables']` ni `['fiscal-book']`; editar producto/stock no refresca la consulta del vendedor.
- **Riesgo:** listas y contadores desactualizados; en el cierre del día, si el vendedor sigue vendiendo en otro equipo, el dueño ve «diferencia 0» con datos viejos y el servidor guarda un descuadre que la pantalla no mostró.
- **Corrección:** un único ayudante de invalidación con todas las claves dependientes de stock/ventas/caja; en caja, `refetch` antes de confirmar el cierre (o `refetchInterval` en `useCashDay`/`useCashMonth`).

### M-8 · En Ventas, el botón «Ver venta y cobrar» queda tapado por el botón «?» y por los avisos — VERIFICADO (código)

> **Estado: CORREGIDO (2026-11-25).** Componente `components/BottomBar.tsx`: publica su altura en `--bottom-bar`; el botón «?», los avisos y el espacio final de la página suben esa altura. El menú lateral publica su ancho en `--nav-width` y la barra empieza ahí (z-20, bajo el menú). Verificado en el navegador con una copia aislada: PC con menú fijo y recogido, y celular (390 px): ni el «?» ni los avisos tocan la barra y el centro de «Ver venta y cobrar» es el botón; sin barra, todo vuelve a su lugar.
- **Dónde:** `features/sales/SalesPage.tsx:69-83` (barra `fixed bottom-0 z-30`), `apps/web/src/App.tsx:186-201` (botón «?» `fixed bottom-5 right-5 z-30`, dibujado después), `components/Toast.tsx:32` (avisos abajo, 5 s, `pointer-events-auto`).
- **Riesgo:** en PC el «?» tapa parte del botón de cobrar; en el celular, tras cada «Agregar», el aviso cubre la barra 5 s. La barra empieza en `md:left-[4.5rem]` y con el menú fijo (16rem) tapa su parte inferior (SOSPECHA visual). *Nota: el estilo del «?» se cambió hoy, pero su posición —y por tanto el choque— ya existía.*
- **Corrección:** ocultar o subir el «?» mientras se muestra la barra; subir los avisos cuando haya barra; que la barra empiece donde termina el menú.

### M-9 · No hay registro persistente de errores — VERIFICADO

> **Estado: CORREGIDO (2026-11-25).** `serve.mjs` guarda la salida en `logs/app-AAAA-MM-DD.log` (30 días, sin colores); `UnexpectedErrorFilter` registra una línea segura por error inesperado (de Prisma solo el código) y responde el 500 genérico. 4 pruebas + prueba real de `serve.mjs` en un puerto aparte.
- **Dónde:** `apps/api/src` no tiene filtro global de excepciones ni logger configurado (solo el `Logger` de backups y `console.log` en `main.ts`).
- **Evidencia:** Nest escribe los 500 en la consola de `start.bat`; al cliente responde un mensaje genérico (correcto, con prueba).
- **Riesgo:** al cerrar la ventana o reiniciar el PC se pierde el rastro de cualquier fallo; no hay forma de diagnosticar «ayer falló una venta». SOSPECHA aparte: los errores de Prisma sin manejar pueden incluir argumentos (teléfonos de clientes) en la consola.
- **Corrección:** `serve.mjs` redirige la salida a `logs/app-YYYY-MM-DD.log` con retención de N días; `ExceptionFilter` que registre código, ruta y usuario (no el cuerpo). Añadir `logs/` a `.gitignore`.

### M-10 · `reset-operational-data.mjs` deja el stock sin kardex — VERIFICADO

> **Estado: CORREGIDO (2026-11-26).** En la misma transacción, tras recrear los triggers, crea un movimiento INITIAL por cada producto con stock (firmado por el primer ADMIN activo), comprueba que 0 productos queden sin cuadrar (si no, cancela todo) y audita `RESET_OPERATIONAL_DATA`. Se niega si algo escucha en `PORT`. Probado sobre una copia de la base real: 613 productos y 856 unidades iguales antes y después, 521 movimientos iniciales, 0 sin cuadrar, 31 triggers.
- **Dónde:** `scripts/reset-operational-data.mjs:28` borra `StockMovement` y conserva `Product.stockOnHand` (a propósito, según su comentario).
- **Riesgo:** rompe la regla «stock = suma del kardex»: la revisión «Revisar la información» (`apps/api/src/backups/integrity.service.ts:67-79`) marcará error en todos los productos con stock, y se pierde la trazabilidad. Tampoco comprueba que la API esté detenida.
- **Corrección:** en la misma transacción, insertar un movimiento INITIAL por cada producto con stock > 0; abortar si la API responde.

### M-11 · La utilidad de una venta se calcula en tres sitios, ninguno en `shared` — VERIFICADO

> **Estado: CORREGIDO (2026-11-26).** `packages/shared/src/sales/profit.ts` (`saleProfit`, `savedSaleProfit`, `totalProfit`, con pruebas) es la fórmula única: la usan la utilidad real de cada venta, el cierre de mes y la estimación del vendedor. Las pruebas existentes de utilidad y cierre de mes dan los mismos resultados.
- **Dónde:** `apps/api/src/sales/sales.service.ts:204-216`, `apps/api/src/cash/month.service.ts:41-47`, `apps/web/src/features/sales/saleDraft.ts:150-160`.
- **Riesgo:** si cambia la regla (p. ej. cómo cuenta la comisión de Mercado Libre), la utilidad de la venta, la del mes y la estimada del vendedor dejan de coincidir sin que ninguna prueba lo detecte. Contradice «toda la lógica de cálculo vive en packages/shared».
- **Corrección:** `saleProfit(...)` en `packages/shared/src/sales/` con prueba, usada en los tres sitios.

### M-12 · La vista previa del cierre del día repite la lógica de la API — VERIFICADO

> **Estado: CORREGIDO (2026-11-26).** `packages/shared/src/cash/closing.ts` (`closingEntries`, `closingOutByAccount`, con pruebas) arma los movimientos del cierre (pago al mecánico, almuerzos, devoluciones). La API los guarda con esa lista y la pantalla calcula con ella el «esperado» antes de cerrar.
- **Dónde:** `apps/web/src/features/cash/cashMath.ts:12-25` vs `apps/api/src/cash/cash.service.ts:381-407`; la API además no usa `discrepancyOf`/`lunchCount` de shared (`:393-397`, `:434`).
- **Riesgo:** un cambio en almuerzos o pago al mecánico haría que la pantalla muestre un «esperado» distinto del que guarda el servidor (descuadres fantasma).
- **Corrección:** `closingEntries(...)` en shared, usada por API y web.

### M-13 · Un movimiento de entrada (IN) del inventario crea cuentas por pagar: efecto oculto y dependencia circular — VERIFICADO

> **Estado: CORREGIDO (2026-11-26).** Regla exacta en CLAUDE.md y aviso en la pantalla de movimientos. `applyMovement` ya solo mueve el stock; la asignación a pedidos y la factura estimada están en `purchasing/receive-goods.ts` (`receiveGoods`), que llaman explícitamente el movimiento manual IN y la recepción del pedido. Prueba nueva: un ADJUST_IN (como el de una anulación) no toca el pedido ni crea factura.
- **Dónde:** `apps/api/src/inventory/stock.service.ts:96-99` → `purchasing/receipt-debt.ts` (crea/modifica un `Payable` «VALOR ESTIMADO»); inventory ↔ purchasing se importan mutuamente.
- **Riesgo:** no está documentado en CLAUDE.md; cualquier cambio en `applyMovement` (que usan ventas, anulaciones e importación) puede alterar las cuentas por pagar sin que nadie lo espere.
- **Corrección:** documentarlo ya; a medio plazo, que `applyMovement` solo mueva stock y que la asignación a pedidos y la deuda las orqueste quien lo llama.

### M-14 · Los tipos de las respuestas de la API están copiados a mano en la web — VERIFICADO

> **Estado: CORREGIDO (2026-11-26).** Los tipos de las respuestas de producto, movimientos, catálogo del vendedor, ventas, caja (día y mes), cuentas por pagar, pedidos y sugerencias viven en `packages/shared` (`responses.ts` de cada módulo); la API declara que los devuelve y la web los importa. Al hacerlo aparecieron y se corrigieron: el «esperado» del día de pagos del cierre de mes (descuadre falso en pantalla), el origen MONTH y `marketplaceFees` sin tipo, y el detalle de factura con campos que la API no manda. Quedan en la web, por ser de bajo riesgo, los de configuración (precios, listas, importación, usuarios, mecánicos y cuentas).
- **Dónde:** `apps/web/src/lib/types.ts` (27 tipos; `Product` en `:21-55` repite `serializeProduct`), más tipos en `cashQueries.ts`, `salesQueries.ts`, `payablesQueries.ts`, `sellerQueries.ts`.
- **Riesgo:** renombrar o quitar un campo en la API no rompe `tsc` en la web; el fallo aparece solo en pantalla.
- **Corrección:** exportar los tipos de respuesta desde shared y declarar el retorno de cada serializador con `satisfies`.

### M-15 · Contraste insuficiente: «Total activo» en tema oscuro y bordes de los campos — VERIFICADO (cálculo WCAG)

> **Estado: CORREGIDO (2026-11-26).** «Total activo» corregido: además del contraste en oscuro, en modo CLARO salía en blanco (texto blanco sobre blanco) porque `.card` está fuera de las capas de Tailwind y su `background` le ganaba al degradado. Ahora usa el azul de marca fijo (#1134c3, 9,1:1) sin `.card`. Borde de los campos también corregido: token `--input-line` (#80879c claro, 3,6:1; #666e86 oscuro, 3,4:1; ≥3:1 también sobre surface-2) en `.input` (campos, selectores, dinero) y en las casillas del selector múltiple.
- **Dónde:** `features/cash/CashPage.tsx:79-82` (blanco sobre `#7c98ff` = **2.69:1**, `text-white/80` = 2.25:1); `theme/theme.css:18,44,286` (borde `.input` `--line` sobre `--surface` = **1.28:1** claro / 1.33:1 oscuro; WCAG 1.4.11 pide 3:1).
- **Riesgo:** el número más importante de la caja es difícil de leer en oscuro; en un local con mucha luz no se distinguen los campos.
- **Corrección:** usar el azul de marca `#1134c3` fijo en esa tarjeta (9.1:1); token `--input-line` (p. ej. `#8b92a8`, ≥ 3:1).

### M-16 · Pantallas que no avisan cuando falla la carga — VERIFICADO

> **Estado: CORREGIDO (2026-11-26).** Componente `components/LoadError` (aviso + «Reintentar») en Configuración (listas, Precios, Usuarios, Mecánicos, Cuentas, Copias), Caja (días y meses cerrados) y Facturas fijas. En Cuentas por pagar la lista ya avisaba. Verificado en el navegador apagando la API de una copia de prueba: aparece el aviso y «Reintentar» vuelve a cargar al encenderla.
| Pantalla | Archivo | Qué se ve si falla |
|---|---|---|
| Configuración › listas (categorías, proveedores, marcas…) | `features/settings/CatalogTab.tsx:121-172` | «No hay resultados.» (engañoso) |
| Configuración › Precios | `features/settings/PricingTab.tsx:174-179` | Cargando para siempre |
| Configuración › Usuarios / Mecánicos / Cuentas / Copias | `UsersTab.tsx:74-113`, `SalesConfigTabs.tsx:106-120`, `BackupsTab.tsx:213-226` | Tabla vacía |
| Caja › Días cerrados / Meses cerrados | `CashHistory.tsx:52-56`, `MonthPanel.tsx:404,430` | Vacío / se oculta |
| Cuentas por pagar › Facturas fijas y resumen | `RecurringTab.tsx:114,219`, `PayablesPage.tsx:89` | Vacío / desaparece |
- **Corrección:** un componente común de estado (cargando / error con «Reintentar» / vacío).

### M-17 · Accesibilidad del foco en diálogos, menú del celular y selectores — VERIFICADO

> **Estado: CORREGIDO (2026-11-26).** Hook `components/useModalFocus` (común a Dialog y al menú del celular `MobileMenu`): si el foco queda fuera, Tab lo devuelve adentro; solo la ventana de arriba maneja Tab y Esc; el panel del selector cuenta como «adentro». Selector: `aria-activedescendant` con id por opción (buscador con rol combobox). Encontrado y corregido además: al abrir un selector el foco nunca pasaba al buscador (se intentaba antes de dibujar el panel). Verificado en el navegador con teclado real.
- `components/Dialog.tsx:34-62`: cuando aparece un formulario dentro (Anular venta, Vaciar venta) el foco cae en `body` y Tab sale del diálogo.
- `App.tsx:140-159`: el menú del celular es `role="dialog" aria-modal` pero no lleva ni atrapa el foco ni bloquea el scroll.
- `components/Select.tsx:144-186`: sin `aria-activedescendant`; el lector de pantalla no anuncia la opción resaltada. (SOSPECHA: el panel en `createPortal` fuera de un diálogo `aria-modal` puede quedar inerte en VoiceOver.)
- **Corrección:** enfocar el campo nuevo; reutilizar `Dialog variant="drawer"` para el menú; ids + `aria-activedescendant` en Select.

### M-18 · Variables de entorno sin validar ni documentar — VERIFICADO (código) · efecto de NaN en el throttler: SOSPECHA

> **Estado: CORREGIDO (2026-11-26).** `config.ts` valida TODAS las variables con Zod (`parseEnv`/`readEnv`): un valor mal escrito detiene la app y dice cuál revisar; los límites de peticiones usan esa lectura validada. Documentadas en .env.example y DESPLIEGUE.md. Pruebas en `config.test.ts`, incluida una que comprueba el .env real del equipo sin mostrar valores. Verificado: con `THROTTLE_LIMIT=abc` no arranca; con el .env real sí.
- **Dónde:** `apps/api/src/app.module.ts:22` (`THROTTLE_LIMIT`), `auth/auth.controller.ts:12` (`AUTH_THROTTLE_LIMIT`), `scripts/backup.mjs:10-11` (`BACKUP_KEEP`, `BACKUP_DIR` resuelto desde la carpeta actual).
- **Evidencia:** faltan en `.env.example`: `THROTTLE_LIMIT`, `AUTH_THROTTLE_LIMIT`, `LOGO_PATH`, `BACKUP_DIR`, `BACKUP_KEEP`, `WEB_DIST`, `WEB_PORT`, `API_URL`; la tabla de `docs/DESPLIEGUE.md:91-98` no incluye `AUTH_SECRET` ni los límites. `.env.example` trae `CORS_ORIGINS=http://localhost:5173` (solo útil en desarrollo).
- **Riesgo:** un valor mal escrito puede apagar el límite de intentos sin aviso (o borrar copias, M-3).
- **Corrección:** validar todo `process.env` con Zod en `config.ts` (la API no arranca si es inválido) y documentarlo; `CORS_ORIGINS` vacío en producción.

### M-19 · Peticiones dobles o inválidas al cambiar filtros — VERIFICADO (código) · el 400 en Historial: SOSPECHA

> **Estado: CORREGIDO (2026-11-26).** Hook `lib/usePageFor` (con prueba): la página vuelve a 1 en el mismo render cuando cambian los filtros, en Inventario, consulta del vendedor, Ventas realizadas e Historial; en Historial el tipo se limpia en el mismo clic que cambia la pestaña. Verificado en el navegador: de página 3, un cambio de filtro hace UNA petición (página 1); cambiar de pestaña con un tipo elegido no pide un tipo inválido.
- **Dónde:** `features/inventory/InventoryPage.tsx:129`, `features/catalog/ProductLookup.tsx:49`, `features/sales/SalesHistory.tsx:22`, `features/history/HistoryPage.tsx:121-122` (reinician la página/tipo con `useEffect`, después del render).
- **Riesgo:** con página > 1, cada cambio de filtro hace dos peticiones; en Historial, al cambiar de pestaña con un tipo elegido, se pide un `source` inválido y puede verse un error un instante.
- **Corrección:** reiniciar página/tipo dentro del mismo `onChange`.

### M-20 · «Por pedir» pinta todas las filas, sin paginación — SOSPECHA (depende del tamaño del inventario real)

> **Estado: CORREGIDO (2026-11-26).** Medido en el navegador con 250 filas: 20–37 ms por tecla (sin problema real). Aun así, los grupos recogidos ya no se dibujan (127 filas en vez de 250; 16–18 ms por tecla) y los grupos se arman sin copiar la lista. Paginar o dibujar por partes queda para cuando los datos reales lo justifiquen.
- **Dónde:** `features/orders/SuggestionsTab.tsx:113-126, 252, 289-356` (grupos recogidos solo con `hidden`, un `<select>` de proveedores por fila, re-render completo por tecla, copia de arreglo por inserción).
- **Riesgo:** al cargar el Excel real con muchos agotados, la pantalla puede volverse lenta.
- **Corrección:** no montar grupos recogidos, fila con `memo`, `push` en vez de copiar; paginar o virtualizar por encima de ~300 filas.

### M-21 · «Pedidos realizados» muestra máximo 50 sin paginación ni aviso — VERIFICADO

> **Estado: CORREGIDO (2026-11-26).** «Pedidos realizados» paginado de a 25 con el componente común `components/Pager` (también lo usa Historial). Verificado en el navegador.
- **Dónde:** `apps/web/src/lib/queries.ts` (`useOrders`, `pageSize=50`) y `features/orders/OrdersTab.tsx`.
- **Riesgo:** al ver todos los pedidos, los más viejos desaparecen sin aviso.
- **Corrección:** paginar como «Ventas realizadas».

---

## BAJA

| # | Hallazgo | Dónde | Estado | Corrección |
|---|---|---|---|---|
| B-1 | Dependencias de **desarrollo** con avisos: `vitest 2.1.8` (crítico, tinypool), `vite 6.0.11` (alto, `server.fs.deny`), `@nestjs/cli 11.0.2` (glob/picomatch), `tsup`/`esbuild`. Riesgo bajo: no se exponen (vite solo en localhost). | `package.json` de cada workspace | **CORREGIDO 2026-11-26** (vitest 2.1.8→5.1.2, vite 6.0.11→6.4.6, tsup 8.3.5→8.5.1, @nestjs/cli 11.0.2→11.0.24; de 23 avisos a 10 y de 2 críticos a 0. Los restantes quedan aceptados y anotados en CLAUDE.md. Compilación, 509 pruebas y las 8 pantallas en el navegador sin errores) | Parches sin cambio de versión mayor: vitest 2.1.9, vite 6.x reciente, @nestjs/cli 11.0.24, tsup 8.5.1; volver a correr pruebas |
| B-2 | Restaurar una copia revive las sesiones abiertas y los usuarios/PIN de esa fecha (p. ej. un vendedor ya desactivado) | `scripts/serve.mjs:21-36` | **CORREGIDO 2026-11-26** (`closeAllSessions` en `serve.mjs` y `restoreOffline`, con prueba; aviso de usuarios en la pantalla) | Borrar `Session` tras la restauración y avisar que revisen usuarios |
| B-3 | Se puede saber si un usuario existe (429 solo si existe y está bloqueado); el último usuario queda en `localStorage` | `auth.service.ts:76-79`; `features/auth/AuthScreens.tsx:12,20` | **RESUELTO 2026-11-26** (la cuenta bloqueada ya responde en el mismo tiempo que un PIN revisado. Se mantiene a propósito el aviso «espera N minutos», útil para la persona real, y recordar el último usuario en el navegador: en un taller los nombres de usuario no son secretos y el bloqueo progresivo (M-2) limita los intentos) | Misma respuesta y tiempo en ambos casos |
| B-4 | `change-pin` no cuenta los PIN actuales fallidos (solo el límite 10/min) | `auth.service.ts:121-123` | **CORREGIDO 2026-11-26** (mismo contador y bloqueo progresivo que el login; al bloquearse cierra las sesiones de esa cuenta; con prueba) | Mismo contador/bloqueo que el login |
| B-5 | Un `.xlsx` manipulado (zip bomb) se descomprime entero en memoria antes de validar filas (solo ADMIN) | `imports/xlsx-io.ts:64-82` | **CORREGIDO 2026-11-26** (`imports/zip-size.ts` lee el índice del ZIP sin descomprimir: más de 60 MB o 5.000 archivos internos se rechazan con mensaje claro; el Excel real del dueño queda dentro del límite; con pruebas) | Rechazar si el tamaño descomprimido declarado supera p. ej. 50 MB |
| B-6 | Productos sin costo: el vendedor podría venderlos a $0 (`costWithIva ?? 0`, `unitPrice` mínimo 0) | `sales.service.ts:63,338`; `shared/src/sales/schemas.ts:29` | **CORREGIDO 2026-11-26** (0 productos activos sin costo hoy, pero el vendedor ya no puede vender uno sin costo: 422 con mensaje claro y la verificación en vivo lo marca «no permitido»; el administrador sí; con prueba) | `unitPrice >= 1` para el vendedor o exigir costo |
| B-7 | `SameSite=Strict` protege por sitio, no por puerto: otro servicio en la misma IP comparte «sitio» | cookie de sesión | **CORREGIDO 2026-11-26** (`CORS_ORIGINS` vacío en .env.example, en la guía y en el .env real: la web y la API comparten dirección y `npm run dev` usa proxy. Verificado: un origen ajeno ya no recibe Access-Control-Allow-Origin) | `CORS_ORIGINS` vacío en producción; opcional comprobar `Origin` en escrituras |
| B-8 | `GET /payables` y `GET /payables/alerts` crean las facturas fijas del mes (escritura en un GET; consultado cada 15 min desde el menú) | `payables.service.ts:92,457-476`; `App.tsx:90` | VERIFICADO · sin riesgo CSRF (ADMIN + Strict) | Decisión del dueño; opcional `POST /payables/ensure-month` |
| B-9 | `?download` del comprobante sin esquema Zod (acepta parámetros desconocidos) | `sales.controller.ts:63` | **CORREGIDO 2026-11-26** (receiptQuerySchema .strict(); con prueba) | `z.object({ download: z.enum(['1']).optional() }).strict()` |
| B-10 | Rutas solapadas: `/stock-movements?productId=` ≈ `/products/:id/movements`; `/price-history?productId=` ≈ `/products/:id/price-history`; `/catalog` vs `/catalogs` se confunden | controladores de inventario | VERIFICADO | Dejar una variante; documentar la diferencia |
| B-11 | Rutas cubiertas solo por la prueba de permisos (sin prueba funcional): `/pricing/history`, `/purchase-orders/:id/export.xlsx`, `/imports/errors.xlsx`, `/pricing/rules`, `/price-history`, `/payables/recurring` | `apps/api/test` | VERIFICADO | Una prueba corta por ruta |
| B-12 | Descargas con `<a href="/api/…">` o `fetch` directo no manejan una sesión vencida (401) | `InventoryPage.tsx:192`, `ImportDialog.tsx:118`, `FiscalBookPage.tsx:48`, `BackupsTab.tsx:240`, `downloadOrder.ts:4`, `receiptActions.ts:9` | SOSPECHA (depende del navegador) | Descargar vía `lib/api.ts` y emitir el evento de 401 |
| B-13 | El Libro fiscal no tiene guía «?» | `App.tsx:26-34` (`SCREENS` sin `libro`) | VERIFICADO | Añadir su guía |
| B-14 | Transacciones largas (recalcular precios/masivos: 60 s) frente a SQLite; los errores P2028/P1008 no se traducen y salen como 500 genérico | `pricing.service.ts:47`, `bulk.service.ts:26`, `common/prisma-errors.ts` | **CORREGIDO 2026-11-26** (`UnexpectedErrorFilter`: P1008/P2024/P2028/P2034 y «database is locked» responden 503 «La base de datos está ocupada…, no se guardó nada»; se registra como advertencia; con prueba. Pendiente opcional: recalcular por lotes si el catálogo crece) | Traducir a «La base está ocupada, intenta de nuevo»; recalcular por lotes si crece el catálogo |
| B-15 | Importación no atómica: un error inesperado la deja a medias y sin registro `IMPORT`; el stock se lee fuera de la transacción del ajuste | `imports/imports.service.ts:145-160, 428-433` | **CORREGIDO 2026-11-26** (un error inesperado detiene la importación en orden: responde la fila y el motivo, audita `stoppedAtRow` y la pantalla avisa que reimportar no duplica; el stock del Excel se fija con `StockService.setStockTo` leyendo el stock dentro de la transacción; con pruebas) | Auditar en `finally`; calcular la diferencia dentro de la transacción; recomendar copia antes de importar |
| B-16 | Copias manuales y «antes de restaurar» nunca se depuran; `backup.mjs` no hace `quick_check`; por defecto las copias quedan en el mismo disco | `scripts/backup.mjs`; `backups.service.ts:51` | **CORREGIDO 2026-11-26** (backup.mjs revisa la copia diaria con quick_check y las tablas; si sale mal la borra, no poda las viejas y termina con error. La retención de manuales y «antes de restaurar» es a propósito: las borra el dueño desde la pantalla, que muestra cuánto ocupan. El otro disco queda en «Al final» de PENDIENTES.md) | Retención para manuales; `quick_check` también en el script; `BACKUP_DIR` en otro disco (ya pendiente) |
| B-17 | «Reglas de protección activas» solo comprueba que cada tabla tenga algún trigger, no cada uno; no vigila PurchaseOrderLine, CashDay, MonthClose, RecurringBill | `backups/integrity.service.ts:123-136` | **CORREGIDO 2026-11-26** (compara contra la lista exacta `EXPECTED_TRIGGERS` (31) y dice cuál falta; una prueba exige que la lista coincida con las migraciones y otra borra una regla y comprueba que se detecta) | Comparar con la lista exacta de 31 triggers |
| B-18 | Reglas sin prueba: `safeCell` (inyección en Excel), no reabrir un día de mes cerrado (`closedMonthOf`), triggers `MonthClose_*`, `RecurringBill_*`, `PriceHistory_no_delete` | `apps/api/test` | **CORREGIDO 2026-11-26** (apps/api/test/database-rules.test.ts: safeCell, día de un mes cerrado, MonthClose_*, RecurringBill_*, PriceHistory_no_delete) | Una prueba por regla (CLAUDE.md lo exige) |
| B-19 | Duplicación pequeña en la API: pendiente de una línea de pedido ×4, `lowStock` repite `needsRestock`, límites del día Bogotá ×3, `idPipe` ×6, `parseWith` ≈ `ZodValidationPipe`, `databasePath()` ×4 (dos desde `cwd`), `safeCell` vive en `inventory/export.service.ts` | varios (ver auditoría de arquitectura) | **CORREGIDO 2026-12-01** (pendiente de una línea de pedido: `linePending`/`pendingOf` en shared/purchasing/order-line.ts, con prueba, en sus 5 usos; `lowStock` = `needsRestock(stockStatus)`; límites del día solo en `common/day-range.ts`; un `idPipe` en `common/id-pipe.ts` para los 9 controladores; `parseWith` y `ZodValidationPipe` con el mismo código en `common/zod-validation.pipe.ts`; `safeCell` en `common/safe-cell.ts`; `databasePath()` ya era uno solo) | Mover a shared / `common/` |
| B-20 | Duplicación en la web: `FilterSelect`/`toOptions`/paginación copiados en `InventoryPage` y `ProductLookup`; formulario de producto duplicado en `ProductFormDialog.tsx:61-89` y `ProductEditForm.tsx:66-112` sin usar el Zod de shared; «hoy en Bogotá» ×5 | `apps/web/src/features/…` | **CORREGIDO 2026-12-01** (`components/FilterSelect` con `toOptions` y `components/Pagination` con `lib/pagination.ts` (prueba) en Inventario, Ventas y la venta actual; las reglas comunes de crear y editar producto en `features/inventory/productFormRules.ts` (prueba; la API sigue validando con el Zod de shared); `ownMarginProblem` en `lib/percent`; «hoy en Bogotá» con `bogotaDay` de shared en Caja, Libro fiscal y Cuentas por pagar) | Componentes comunes; usar `productCreateSchema`; `bogotaDay` de shared |
| B-21 | Un cálculo de precio en la UI fuera de shared (parte de un costo ya redondeado; puede diferir unos pesos del motor) | `features/settings/PricingTab.tsx:39` | **CORREGIDO 2026-11-26** (`calculatePrice` devuelve `priceBeforeRounding`; la pantalla lo usa; prueba con el caso que difería un peso) | Que `calculatePrice` devuelva el precio antes de redondear |
| B-22 | Servicios grandes con varias responsabilidades: `payables.service.ts` (530 líneas: facturas + fijas + generación automática), `cash.service.ts` (503; `closeDay` ~110 líneas; exporta utilidades que usa payables) | `apps/api/src/payables`, `apps/api/src/cash` | **CORREGIDO 2026-12-01** (facturas fijas en `payables/recurring-bills.service.ts` (`RecurringBillsService`; `PayablesService` baja de 540 a 392 líneas); las reglas de los días (`today`, `closeBlock`, `assertEditableDay`, `closedMonthOf`) en `cash/cash-rules.ts`, y ningún servicio importa ya `cash.service`. `closeDay` sigue en un método: lo que calcula ya vive en shared (M-12)) | Separar `RecurringBillsService`; mover utilidades a `cash-rules.ts` |
| B-23 | ESLint sin reglas con tipos: faltan `no-floating-promises` / `no-misused-promises` (atrapan un `await` olvidado en una transacción); el comentario de `no-useless-assignment` no corresponde | `eslint.config.mjs` | **CORREGIDO 2026-11-26** (`no-floating-promises` y `no-misused-promises` con `projectService`; el código no tenía ninguna; las pruebas de la API quedan fuera porque `node:test` devuelve promesas) | Activar solo esas dos con `projectService` |
| B-24 | La API importa `zod` (8 archivos) sin declararlo; `scripts/backup.mjs` usa `@prisma/client` sin declararlo en la raíz (funciona por el hoisting de workspaces) | `apps/api/package.json` | **CORREGIDO 2026-11-26** (la API declara `zod` 4.6.7; `@prisma/client` en `scripts/backup.mjs` sigue llegando por la API) | Declarar `"zod": "4.6.7"` en la API |
| B-25 | Código muerto: `monthOf`, `SALE_CHANNEL_LABELS`, `MANUAL_ENTRY_TYPES`/`ManualEntryType`, `CASH_ENTRY_SOURCES`/`CashEntrySource`, `RestoreInput`, `SaleLineInput` sin uso; ~20 `export` innecesarios; columna `Product.attributes` sin uso | `packages/shared/src/…` (`payables/calc.ts:69`, `sales/constants.ts:34`, `cash/constants.ts:37-42`, `backups.ts:27`, `sales/schemas.ts:87`); `schema.prisma:160` | **CORREGIDO 2026-11-26** (borradas las 5 exportaciones sin uso; `CashEntrySource` ahora se usa; `Product.attributes` se deja: quitarla reconstruye la tabla y sus triggers) | Borrar en un solo cambio de limpieza |
| B-26 | Accesibilidad menor: `role="menu"` sin flechas (`MoreMenu.tsx:63-89`); la guía no atrapa el foco (`Tour.tsx:72-84`); pestañas con `aria-controls` a paneles inexistentes y `OrdersPage` sin `Tabs`; avisos de error `polite` que se van en 5 s; `document.title` fijo; ⓘ de 20 px (`InfoTip.tsx:55`); productos desactivados con 2.67:1 de contraste | `apps/web/src/components/…` | **CORREGIDO 2026-12-01** (`MoreMenu`: foco en la primera opción, ↓ ↑ Inicio Fin con `lib/menuKeys.ts` (prueba), Esc devuelve el foco al botón y Tab cierra; `Tour`: Tab da la vuelta dentro de la tarjeta; `TabPanel` en Caja, Cuentas por pagar y Ventas, y Pedidos usa `Tabs`; avisos de error `role=alert`, 10 s y botón «Cerrar aviso»; `document.title` ya cambiaba (2026-11-28); ⓘ de 24 px; desactivados con fondo propio en vez de `opacity-60`) | Ajustes puntuales |
| B-27 | El detalle de producto monta sus 4 pestañas (2 peticiones extra por apertura) | `product/ProductDialog.tsx:129-133` | **CORREGIDO 2026-11-26** (cada pestaña se monta al abrirla por primera vez; 1 petición al abrir en vez de 3; probado en el navegador) | Montar al primer uso |
| B-28 | Diálogos con `94vh`/`90vh` pueden cortar el pie en móviles; `revokeObjectURL` inmediato puede romper descargas en Safari; las búsquedas no cancelan peticiones viejas (`signal`) | `Dialog.tsx:93-94`, `lib/api.ts:35-38, 89-96` | **CORREGIDO 2026-11-26** (`dvh` con respaldo en `vh`; `revokeObjectURL` un minuto después). Cancelar búsquedas viejas con `signal`: no hace falta (TanStack Query descarta la respuesta vieja) | `dvh`; revocar con `setTimeout`; pasar `signal` |
| B-29 | Cobertura estimada (sin herramienta): todo módulo de la API tiene pruebas de integración salvo `inventory/export.service` y `purchasing/order-xlsx`; shared cubre los motores (precios, caja, mes, cuentas, libro fiscal, ventas, importación); web solo funciones puras (lo acordado) | `apps/*/test`, `*.test.ts` | VERIFICADO (cruce de archivos) | Instalar `@vitest/coverage-v8` si se quiere medir |
| B-30 | Documentación desactualizada: CLAUDE.md dice `NUMERIC(14,2)` (es `Int` en pesos), `SELECT … FOR UPDATE` (es bloqueo optimista), «TanStack Table» (no instalado), `Docs/` (es `docs/`), y «Credenciales: ⏎pm run db:seed» (falta la `n`); comentario roto «(⏎eceipts)» en `stock.service.ts:56-57` | CLAUDE.md, `stock.service.ts` | **CORREGIDO 2026-11-26** (CLAUDE.md al día; el comentario roto se arregló en M-13) | Corregir textos |
| B-31 | Herramientas: `@types/node 22` con Node 26 en uso; sin `engines` en ningún `package.json`; vitest trae su propio vite 5 (dos versiones de Vite) | `package.json` | **CORREGIDO 2026-11-26** (`engines: node >=22`; `@types/node` 22 se deja, sin urgencia) | Fijar `engines` y alinear `@types/node` |
| B-32 | Versiones mayores atrasadas (informativo, sin presión): NestJS 11→12, Prisma 6→7 (riesgo ya aceptado), React 18→19, Vite 6→8, Vitest 2→5 | `npm outdated` | VERIFICADO | Planificar por separado; no «actualizar todo» |

---

## Encontrado y corregido durante las correcciones (2026-11-26)

| Hallazgo | Corrección |
|---|---|
| Al abrir un selector con buscador el foco nunca pasaba al buscador (se intentaba antes de dibujar el panel) | `components/Select.tsx` pone el foco cuando el panel ya está dibujado (con M-17) |
| Tras actualizar la app con la página abierta, una pantalla aún no visitada no cargaba («Failed to fetch dynamically imported module») | `lib/newVersion.ts`: recarga la página una vez (máximo cada 30 s) con el aviso de Vite y en cada pantalla (`lazyPage`); con prueba |
| Cualquier error al dibujar una pantalla dejaba toda la app en blanco | `components/ScreenErrorBoundary`: aviso con «Recargar la página» y el menú sigue funcionando |

## Comprobado y correcto

- **Inyección:** no hay `$queryRawUnsafe`/`$executeRawUnsafe` ni `Prisma.raw`; el SQL crudo es estático o parametrizado (`VACUUM INTO ${ruta}`); el orden dinámico sale de listas cerradas (`z.enum`); los scripts usan `spawn` con argumentos fijos y validan nombres de triggers.
- **Autorización:** `AuthGuard` global deniega por defecto; solo `health`, `auth/status`, `auth/setup` y `auth/login` son públicos; el vendedor solo llega a `/auth/*`, `/catalog/*` y `/sales/*` (con `profit` y `void` cerrados a ADMIN); el rol se lee de la BD en cada petición. Una prueba recorre **todas** las rutas comprobando 401 sin sesión y 403 al vendedor. El front no llama a ninguna ruta inexistente y si un vendedor escribe a mano una pantalla de admin, ve Ventas sin error.
- **Datos expuestos:** serializadores con lista blanca; `SALE_SELECT` sin `unitCost`/`listPrice`; el catálogo del vendedor sin costo, descuento, utilidad ni números de mínimo/objetivo; nunca se devuelve el hash del PIN.
- **Sesiones y PIN:** token aleatorio de 32 bytes, solo su SHA-256 en BD; cookie HttpOnly + Strict; revocación al cerrar sesión, desactivar, cambiar rol o PIN; `trust proxy` apagado; creación del primer admin a prueba de carreras (con prueba); PIN triviales rechazados; la API no arranca sin `AUTH_SECRET` ≥ 32.
- **Validación y archivos:** todo cuerpo/query/param pasa por Zod `.strict()` (salvo B-9); importación limitada por tamaño y firma; nombres de copia validados con expresión regular (sin salir de la carpeta); restauración desde la app revisa la copia, guarda una previa, audita y cambia el archivo antes de abrir la BD.
- **Salida:** `safeCell` neutraliza `= + - @` en los Excel exportados; sin `dangerouslySetInnerHTML`; enlaces de WhatsApp/correo con `encodeURIComponent`.
- **HTTP:** Helmet con CSP (HSTS apagado por decisión documentada para HTTP en LAN), CORS con lista, JSON ≤ 1 MB, `Cache-Control: no-store` en `/api`, errores genéricos sin pila ni SQL (con prueba).
- **Dominio:** `stockOnHand` solo se escribe en `stock.service.ts` con bloqueo optimista y movimiento en la misma `tx`; las ~55 llamadas a auditoría dentro de transacciones usan `tx`; triggers de stock no negativo y append-only presentes tras todas las migraciones; versiones fijadas sin `^`/`~`; `strict` + `noUncheckedIndexedAccess`; sin `any`; controladores delgados; motor de precios y 50/50 del mecánico solo en shared.
- **Código muerto:** ninguna dependencia, endpoint, script, componente ni archivo sobrante; ni un TODO/FIXME.
- **Interfaz:** pantallas cargadas bajo demanda (el vendedor nunca baja las de admin); paginación en servidor; debounce en búsquedas; sin fugas de memoria (todos los listeners y temporizadores se limpian); `text-muted` y los textos sobre fondos suaves pasan AA en ambos temas; enlace «Saltar al contenido» y `prefers-reduced-motion`.

## Orden sugerido para corregir

> Lo que sigue pendiente, con casillas para ir marcando, está en [PENDIENTES.md](PENDIENTES.md).

1. **Antes de instalar en el PC del taller:** A-1, A-2, M-3, M-6, M-9 (operación segura: cambiar de PC, restaurar, copias, actualizar, logs).
2. **Antes de subir a GitHub:** M-4.
3. **Decisión del dueño + seguridad:** M-1 (cuánto ve el vendedor), M-2 (bloqueo atómico), B-2, B-4.
4. **Integridad de datos:** M-5, M-10, M-13 (documentar), B-15, B-17, B-18.
5. **Uso diario:** M-7, M-8, M-15, M-16, M-17, M-19, M-21.
6. **Mantenimiento:** M-11, M-12, M-14, M-18, B-1 y el resto de Bajas en lotes pequeños.
