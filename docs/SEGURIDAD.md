# Seguridad, rendimiento y lineamientos (revisión 2026-11-24)

## Qué se revisó y cómo se vigila
- **Matriz de rutas** (`apps/api/test/security-routes.test.ts`): la prueba lista TODAS las rutas de la API (también las futuras) y comprueba en el servidor real que: solo 4 son públicas (salud, estado, acceso, primer administrador); el vendedor solo entra a Ventas y a su sesión; sin sesión todo da 401; el vendedor recibe 403 en lo de administrador. Una ruta nueva nace cerrada: si se abre al vendedor hay que editar la lista de la prueba (queda visible en la revisión).
- **Cabeceras** (helmet): CSP `default-src 'self'`, `nosniff`, `X-Frame-Options`, sin `X-Powered-By`. Sin HSTS porque se sirve por HTTP en la red local (reactivar si algún día hay HTTPS).
- **Datos privados**: toda respuesta de `/api` sale con `Cache-Control: no-store` (el navegador no la guarda en computadores compartidos).
- **Sesiones**: cookie `maxi_session` HttpOnly + SameSite=Strict (+Secure con https); solo se guarda el hash del token; PIN con bcrypt + secreto del servidor; bloqueo progresivo tras 5 intentos (10, 30 y 60 minutos; contador atómico, no se salta con intentos simultáneos) y límite por dirección.
- **Inyección**: solo Prisma con consultas parametrizadas; sin `$queryRawUnsafe`; órdenes y columnas con listas blancas; toda entrada validada con Zod.
- **XSS**: sin `dangerouslySetInnerHTML`; Excel exportado neutraliza celdas que empiezan con `= + - @`.
- **Errores**: sin pila de llamadas, rutas ni SQL en las respuestas (hay prueba).
- **Importación**: límite de tamaño, solo .xlsx/.xlsm, macros nunca se ejecutan.

## Rendimiento
- Compresión gzip de las respuestas; la web se carga por pantallas (principal 624 → 352 KB; el vendedor no descarga las pantallas del administrador).
- Con 6.000 productos: lista de inventario ~60 ms, consulta del vendedor ~25 ms, caja/cuentas ~20 ms, «Por pedir» ~450 ms (aceptable; es lo primero a optimizar si crece).

## Riesgos aceptados / pendientes
- `npm audit`: `deepmerge-ts` y `effect` dentro del CLI de Prisma 6 (solo desarrollo) y `uuid` (moderado, vía exceljs). Revisar cuando haya versiones corregidas; no usar `audit fix --force`.
- 2026-11-24: se aplicaron las actualizaciones menores (compression 1.8.2, rxjs 7.8.2, tsx 4.23.15, @types/express 5.0.6, tailwindcss y @tailwindcss/vite 4.3.5) con todas las pruebas en verde. El audit sigue mostrando solo lo ya aceptado (Prisma CLI y uuid de exceljs).
- Versiones mayores disponibles NO aplicadas (NestJS 12, React 19, Vite 8, Prisma 7, vitest 5, TypeScript 7): migrar de una en una, con las pruebas verdes, cuando haya tiempo; nada de esto es urgente.
- Si se expone fuera de la red local: HTTPS, HSTS y Tailscale/VPN; nunca abrir el puerto a internet.
- Git/GitHub pendiente: repositorio PRIVADO y sin `.env`, base de datos, `backups/` ni el Excel.

## Lineamientos de desarrollo (resumen; el detalle está en CLAUDE.md)
Inglés en el código y español en la interfaz; lógica de negocio solo en `packages/shared`; cada regla nueva con su prueba; antes de cerrar: prettier, eslint, tsc, tests y build en verde; migraciones que reconstruyen tablas deben recrear sus triggers.

## Dejar la base limpia para pruebas
Con la API detenida: `npm run backup` y luego `npm run db:reset-operational -- --yes`. Borra ventas, pedidos, movimientos, cuentas por pagar y cierres; conserva productos (con su stock actual), catálogos, precios, usuarios, mecánicos, cuentas, auditoría e historial de precios.
