# MAXIREPUESTOS

Sistema de gestión para un almacén y taller de repuestos de suspensión: inventario, pedidos a proveedores, ventas (repuestos, repuestos de segunda y mano de obra), cierre de caja, cuentas por pagar, libro fiscal y tablero. Funciona en el navegador, en una sola bodega y en una red local de confianza.

> Las reglas de negocio y las convenciones de código están en [CLAUDE.md](CLAUDE.md) (es la referencia principal).

## Qué incluye hoy

| Módulo            | Qué hace                                                                                                                                                                                         |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Inventario**    | Productos con SKU automático, stock por kardex (nunca negativo), estados (agotado / stock bajo / faltan N / disponible), precio calculado con una sola regla, importar y exportar Excel.          |
| **Pedidos**       | Productos por pedir agrupados por proveedor: primero lo que se acabó por **ventas recientes** (últimos 60 días, ya marcado) y aparte los **agotados de antes** (sin marcar). Borrador del pedido, solicitud lista para enviar (WhatsApp, correo, PDF), recepción con cantidades reales. |
| **Historial**     | Movimientos de stock y cambios de precio de todo el inventario.                                                                                                                                  |
| **Ventas**        | Repuestos, repuestos de segunda y mano de obra (50/50 con el mecánico). En «Venta actual» se buscan y agregan repuestos **sin cerrarla** (con filtros de categoría y marca). Pagos por cuenta, crédito y abonos, Mercado Libre, comprobante en PDF/WhatsApp. En «Ventas realizadas»: con qué se pagó cada venta y **lo cobrado por cuenta**, con el cuadre frente a lo vendido. |
| **Cierre de caja** | Cuadre diario del efectivo y de cada cuenta, descuadre acumulado, cierre de mes con la utilidad y el reparto, y el **registro de traslados** entre cuentas. **Sin saldo no sale plata**: ningún pago, gasto, retiro ni traslado deja una cuenta en negativo. |
| **Cuentas por pagar** | Facturas de proveedores, arriendo y servicios (las fijas se crean solas cada mes), con avisos de vencimiento y la capacidad de pago. |
| **Tablero y libro fiscal** | Valor de la mercancía, ventas, más vendidos y qué pedir; ingresos y compras del mes para el libro fiscal. |
| **Configuración** | Reglas de precio (IVA, redondeo, utilidad general y por categoría, descuento por proveedor) y las listas: categorías, proveedores, marcas, posiciones, lados y ubicaciones.                      |

## Cómo se ejecuta (Windows)

Requisitos: Node 22 LTS o superior y `npm`.

```powershell
npm install            # solo la primera vez
copy .env.example .env # solo la primera vez; ajusta lo que necesites
npm run db:deploy -w @maxi/api   # crea/actualiza la base de datos (migraciones)
npm run db:seed        # solo la primera vez: usuario local y categorías
npm run dev            # API en http://localhost:3000 y web en http://localhost:5173
```

Para detenerla: `Ctrl+C` en esa terminal.

**Uso diario (producción, un solo puerto):** doble clic en `scripts\start.bat` y abre la dirección que muestra. Guía completa en [docs/DESPLIEGUE.md](docs/DESPLIEGUE.md).

## Comandos

| Comando                          | Para qué                                                                                                                                                                                              |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run dev`                    | Desarrollo: API + web con recarga automática.                                                                                                                                                         |
| `npm run build`                  | Compila shared, API y web.                                                                                                                                                                            |
| `npm run start`                  | Arranca la API compilada (sirve también la web).                                                                                                                                                      |
| `npm test`                       | Todas las pruebas: reglas compartidas, API completa con base de datos temporal (stock, productos, listas, pedidos, importación, precios, auditoría) y funciones de la web. No tocan tu base de datos. |
| `npm run lint`                   | ESLint: busca errores y malas prácticas (`lint:fix` arregla lo automático).                                                                                                                           |
| `npm run format`                 | Prettier: deja todo el código con el mismo estilo (`format:check` solo revisa).                                                                                                                       |
| `npm run db:migrate`             | Crea una migración nueva (desarrollo).                                                                                                                                                                |
| `npm run db:deploy -w @maxi/api` | Aplica las migraciones pendientes (con la app detenida).                                                                                                                                              |
| `npm run db:seed`                | Datos iniciales (idempotente).                                                                                                                                                                        |
| `npm run backup`                 | Copia de seguridad de la base de datos.                                                                                                                                                               |

## Estructura

```
apps/api         NestJS + Prisma + SQLite (data/maxirepuestos.db); pruebas en apps/api/test
apps/web         React + Vite + Tailwind + TanStack Query
packages/shared  Zod, tipos y motor de precios, compartidos por API y web
scripts          start.bat, backup, restore, red local, inicio automático
Docs             DESPLIEGUE.md, BACKUP.md, IMPORTACION.md, Excel de referencia
Img              logos
```

Las reglas de negocio (stock, precios, pedidos) viven en `packages/shared` y en los servicios de la API; la web solo las muestra. **La API es la autoridad**: valida todo con Zod aunque la web ya lo valide.

## Documentación

- [docs/IMPORTACION.md](docs/IMPORTACION.md) — cómo cargar productos desde Excel.
- [docs/DESPLIEGUE.md](docs/DESPLIEGUE.md) — instalarla en el PC del taller, abrirla desde otros equipos y desde casa, actualizar.
- [docs/BACKUP.md](docs/BACKUP.md) — respaldos, agendarlos y restaurar.
- [CLAUDE.md](CLAUDE.md) — reglas de dominio, convenciones, seguridad y decisiones.

## Seguridad (importante)

Cada persona entra con su **usuario y un PIN** de 4 a 6 números. Hay dos roles: **Administrador** (todo) y **Vendedor** (solo Ventas). Los PIN se guardan cifrados con un secreto del servidor (`AUTH_SECRET` en `.env`, que se genera solo), tras 5 intentos fallidos el usuario se bloquea 10 minutos (30 y 60 si se repite), y toda acción queda firmada en la auditoría.

**La sesión** dura 12 horas y se renueva sola mientras la persona usa la app (clic, teclado, rueda del mouse o toque): se cierra tras 12 horas **sin usarla**, aunque la pestaña quede abierta. También se cierra al instante con «Cerrar sesión», al cambiar o restablecer el PIN, o si un administrador desactiva al usuario o le cambia el rol.

La primera vez que se abre la app pide crear al **primer administrador** (hazlo justo al instalar). Los demás usuarios los crea ese administrador en Configuración › Usuarios.

Aunque ya hay inicio de sesión, un PIN corto es una protección modesta: úsala en tu red local o con Tailscale y **no la expongas a internet** sin HTTPS. Detalle técnico en [CLAUDE.md](CLAUDE.md).

## Estado del proyecto

**En producción desde el 2026-11-26** (arranque oficial con datos reales el 1 de diciembre). Todas las fases están hechas y aprobadas por el dueño: inventario, precios, importación de Excel, pedidos, usuarios con PIN y roles, ventas (con comprobante y Mercado Libre), cierre de caja diario y de mes, cuentas por pagar, libro fiscal y el **Tablero** (valor de la mercancía, ventas, más vendidos y qué pedir).

Instalación del PC del taller completa: arranque automático, copia de seguridad de lunes a sábado a las 4:50 pm (en el PC y en Google Drive), acceso por la red local y por Tailscale. El código está en GitHub (privado), un cambio por corrección.

Forma de trabajo: cada cambio se prueba primero en el **ambiente de pruebas** (`qa\iniciar-pruebas.bat`, puerto 3100, con datos inventados) y solo con la aprobación del dueño pasa a producción.

Ya están cargados el inventario real (30 de noviembre), las facturas fijas y los saldos iniciales de la caja (1 de diciembre).

Pendiente: mantenimiento menor (ordenar código, accesibilidad) y traducir al español los comentarios viejos del código: ver [PENDIENTES.md](PENDIENTES.md).
