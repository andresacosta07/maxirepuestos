# Pendientes — MAXIREPUESTOS

**Actualizado:** 2026-11-25. Cada código (A-1, M-5, B-2…) es un hallazgo de [AUDITORIA.md](AUDITORIA.md), donde están la evidencia, el riesgo y la corrección propuesta. Al corregir uno: marcarlo allí como corregido y quitarlo de aquí.

## Lo que ya está hecho

- **Altos:** A-1 (cambiar de PC sin perder el acceso + `npm run admin:reset-pin`) y A-2 (restaurar por comandos sin perder el `-wal`).
- **Medios:** M-1 (mitigado, riesgo aceptado), M-2 (bloqueo de PIN atómico y progresivo), M-3 (`BACKUP_KEEP`), M-4 (`.gitignore`), M-6 (`start.bat` recompila si el código cambió), M-8 (barra de Ventas), M-9 (registros en `logs\`).
- Git con un cambio por corrección. Lint, formato, tipos y **476 pruebas** pasan.

## 1. Antes de usar la app en el taller

- [ ] Abrir `scripts\start.bat` una vez: compila y aplica la migración `20261204000000_progressive_lock` (copia previa: `backups\maxirepuestos-2026-11-25T21-08-14-618.db`). Entrar, vender una prueba y revisar que exista `logs\app-AAAA-MM-DD.log`.
- [x] Acceso remoto con Tailscale y firewall solo en redes privadas (2026-11-25; ver [docs/DESPLIEGUE.md](docs/DESPLIEGUE.md) §5).
- [ ] Guardar una copia del `.env` aparte y en privado (USB o nube personal): sin él los PIN no funcionan en otro PC.

## 2. Hallazgos de la auditoría que faltan (en este orden)

### Seguridad
- [ ] **B-2** Restaurar una copia revive las sesiones y usuarios de esa fecha → borrar las sesiones después de restaurar.
- [ ] **B-4** «Cambiar mi PIN» no cuenta los PIN actuales equivocados → usar el mismo contador y bloqueo del inicio de sesión.
- [ ] Menores: B-3 (saber si un usuario existe), B-5 (Excel inflado), B-6 (productos sin costo a $0), B-7 (`CORS_ORIGINS` en producción), B-9 (`?download` sin Zod).

### Integridad de los datos
- [ ] **M-5** La regla de la base que impide editar movimientos de caja no protege todas las columnas → migración nueva.
- [ ] **M-10** `reset-operational-data.mjs` deja el stock sin su kardex.
- [ ] **M-13** Un movimiento de entrada (IN) crea cuentas por pagar sin que esté documentado.
- [ ] B-14 (base ocupada → error genérico), B-15 (importación no atómica), B-16 (retención de copias manuales), B-17 (revisión de triggers imprecisa), B-18 (reglas sin prueba).

### Uso diario
- [ ] **M-7** Pantallas que no se actualizan solas: una venta no refresca «Ventas realizadas», el número de «Pedidos» ni la caja; recibir un pedido no refresca cuentas por pagar. Importante para cerrar caja mientras el vendedor vende.
- [ ] **M-15** Contraste del borde de los campos («Total activo» ya corregido).
- [ ] **M-16** Pantallas de Configuración, Caja y Cuentas por pagar que no avisan si falla la carga.
- [ ] **M-17** Foco del teclado en diálogos, menú del celular y selectores.
- [ ] M-19 (peticiones dobles al filtrar), M-20 («Por pedir» con muchas filas; revisar al cargar el Excel real), M-21 (pedidos realizados: máximo 50).

### Mantenimiento
- [ ] **M-11 / M-12** La utilidad de una venta y la vista previa del cierre están calculadas fuera de `packages/shared`.
- [ ] **M-14** Tipos de las respuestas de la API copiados a mano en la web.
- [ ] **M-18** Variables de entorno sin validar ni documentar (`THROTTLE_LIMIT`, `AUTH_THROTTLE_LIMIT`, `LOGO_PATH`…).
- [ ] **B-1** Parches de dependencias de desarrollo (vitest 2.1.9, vite 6.x, @nestjs/cli 11.0.24, tsup 8.5.1).
- [ ] B-19 a B-32: duplicaciones pequeñas, accesibilidad menor, documentación desactualizada, código sin uso (8 exportaciones de `packages/shared`).

## 3. Siguientes fases del proyecto

- [ ] Cargar el Excel real del inventario. Antes: exportar el inventario actual, crear los proveedores (la importación ya no los crea) y limpiar la base de pruebas.

## 4. Al final (cuando estén el inventario real y los pendientes de la auditoría)

Decisión del usuario (2026-11-25): la instalación definitiva se hace al terminar todo lo anterior. Guía: [docs/DESPLIEGUE.md](docs/DESPLIEGUE.md).

- [ ] Arranque automático al encender el PC: `scripts\install-autostart.ps1`.
- [ ] Backup diario agendado: `scripts\schedule-backup.ps1`, con `BACKUP_DIR` en otro disco o en una carpeta sincronizada.
- [ ] Marcar como **Privada** la red Wi-Fi del taller (para que los equipos del taller entren por la red local, además de Tailscale).

## Decisiones ya tomadas (no son pendientes)

- **M-1:** el vendedor sigue viendo la utilidad en pesos y % al cambiar un precio (riesgo aceptado; hay límite por minuto y auditoría).
- **M-2:** bloqueo progresivo sí; PIN de 6 dígitos obligatorio para ADMIN, no.
- **A-1:** existe el restablecimiento de emergencia del PIN de administrador, solo en el PC servidor y con la app detenida.
