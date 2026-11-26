// Deja la base LISTA PARA EMPEZAR EN PRODUCCIÓN (decisión del usuario 2026-11-26, arranque el 1 de diciembre).
//
// CONSERVA: usuarios y sesiones, categorías, proveedores, marcas, posiciones, lados, ubicaciones, mecánicos, cuentas de pago,
// la configuración de precios (PricingRule) y de caja (almuerzo e inversión). Las copias de seguridad son archivos: no se tocan.
// BORRA: productos (inventario y stock), kardex, historial de precios, pedidos, ventas, pagos, caja (movimientos, cierres de día
// y de mes, saldos iniciales), cuentas por pagar, facturas fijas y el historial de auditoría. Los consecutivos vuelven a empezar
// (SKU por categoría, VEN-000001, PED-000001) y la caja queda sin fecha de inicio (se escriben de nuevo los saldos iniciales).
//
// Los triggers de solo inserción se quitan únicamente dentro de UNA transacción y se vuelven a crear antes de que termine.
// Uso (con la app DETENIDA y después de `npm run backup`):  node --env-file=.env scripts/reset-for-production.mjs --yes
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { createConnection } from 'node:net';
import { isAbsolute, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

if (!process.argv.includes('--yes')) {
  console.error('Esto BORRA el inventario, las ventas, la caja, las cuentas por pagar y la auditoría. Corre primero el backup y agrega --yes.');
  process.exit(1);
}

const dbUrl = process.env.DATABASE_URL ?? '';
if (!dbUrl.startsWith('file:')) throw new Error('DATABASE_URL debe ser un archivo SQLite (file:...)');
const rawPath = dbUrl.slice('file:'.length);
const dbPath = isAbsolute(rawPath) ? rawPath : resolve(process.cwd(), 'apps/api/prisma', rawPath);
if (!existsSync(dbPath)) throw new Error(`No existe la base de datos: ${dbPath}`);

/** Si algo escucha en el puerto de la app (en caso de duda, «encendida»). */
function appIsRunning(port) {
  return new Promise((done) => {
    const socket = createConnection({ host: '127.0.0.1', port });
    socket.setTimeout(3000);
    socket.once('connect', () => {
      socket.destroy();
      done(true);
    });
    socket.once('timeout', () => {
      socket.destroy();
      done(true);
    });
    socket.once('error', (error) => done(error.code !== 'ECONNREFUSED'));
  });
}

const port = Number(process.env.PORT ?? 3000);
if (await appIsRunning(port)) {
  console.error(`La app está encendida (algo responde en el puerto ${port}). Detenla (Ctrl+C en la ventana de start.bat) y vuelve a intentar.`);
  process.exit(1);
}

// Primero las tablas hijas (apuntan a sus tablas padre).
const TABLES = [
  'SaleLine',
  'SalePayment',
  'CashCloseLine',
  'CashDay',
  'CashEntry',
  'MonthClose',
  'Sale',
  'AccountOpening',
  'Payable',
  'RecurringBill',
  'PurchaseOrderLine',
  'PurchaseOrder',
  'StockMovement',
  'PriceHistory',
  'ProductLocation',
  'Product',
  'AuditLog',
];
const SAFE_NAME = /^[A-Za-z0-9_]+$/;
const count = (db, table) => db.prepare(`SELECT COUNT(*) AS n FROM "${table}"`).get().n;

const db = new DatabaseSync(dbPath);
db.exec('PRAGMA busy_timeout = 5000');
db.exec('PRAGMA foreign_keys = ON');
try {
  db.exec('BEGIN IMMEDIATE');
  const placeholders = TABLES.map(() => '?').join(',');
  const triggers = db.prepare(`SELECT name, sql FROM sqlite_master WHERE type = 'trigger' AND tbl_name IN (${placeholders})`).all(...TABLES);
  const totalTriggers = db.prepare(`SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'trigger'`).get().n;
  for (const { name } of triggers) {
    if (!SAFE_NAME.test(name)) throw new Error(`Nombre de trigger inesperado: ${name}`);
    db.exec(`DROP TRIGGER "${name}"`);
  }
  for (const table of TABLES) {
    const { changes } = db.prepare(`DELETE FROM "${table}"`).run();
    console.log(`${table}: ${changes} filas borradas`);
  }
  db.exec('UPDATE "Category" SET "skuSeq" = 0');
  db.exec('UPDATE "CashSettings" SET "openingDate" = NULL');
  for (const { sql } of triggers) db.exec(sql);

  const after = db.prepare(`SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'trigger'`).get().n;
  if (after !== totalTriggers) throw new Error(`Quedaron ${after} triggers de ${totalTriggers}: se cancela todo.`);
  const broken = db.prepare('PRAGMA foreign_key_check').all();
  if (broken.length > 0) throw new Error(`${broken.length} filas apuntan a datos borrados: se cancela todo.`);
  const left = TABLES.filter((table) => count(db, table) > 0);
  if (left.length > 0) throw new Error(`Quedaron filas en: ${left.join(', ')}. Se cancela todo.`);

  // Lo firma el primer administrador activo: queda como el primer registro de la auditoría nueva.
  const signer = db.prepare(`SELECT id FROM "User" WHERE role = 'ADMIN' AND isActive = 1 AND username IS NOT NULL ORDER BY createdAt LIMIT 1`).get();
  if (!signer) throw new Error('No hay ningún administrador activo para firmar la limpieza.');
  db.prepare('INSERT INTO "AuditLog" (id, entity, entityId, action, userId, changes, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
    randomUUID(),
    'Database',
    'RESET',
    'RESET_FOR_PRODUCTION',
    signer.id,
    JSON.stringify({ tables: TABLES, via: 'scripts/reset-for-production.mjs' }),
    Date.now(),
  );
  db.exec('COMMIT');
  console.log(`Listo. Triggers: ${after} (sin cambios). La base quedó lista para empezar en producción.`);
} catch (error) {
  try {
    db.exec('ROLLBACK');
  } catch {
    /* no había transacción abierta */
  }
  throw error;
} finally {
  db.close();
}
