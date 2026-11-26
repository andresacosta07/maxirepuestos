// Leaves the database "clean for testing": deletes sales, orders, stock movements, payables and cash closes.
// KEEPS products (with the stock they have now: each one gets a new INITIAL movement so its stock still matches its kardex),
// catalogs (categories, brands, suppliers, positions, sides, locations), pricing rules, users and sessions, mechanics,
// payment accounts, settings, the audit log and the price history.
// The append-only triggers are dropped only inside ONE transaction and recreated before it ends.
// Usage (API stopped):  node --env-file=.env scripts/reset-operational-data.mjs --yes
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { createConnection } from 'node:net';
import { isAbsolute, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

if (!process.argv.includes('--yes')) {
  console.error('Esto BORRA ventas, pedidos, movimientos, cuentas por pagar y cierres. Corre primero el backup y agrega --yes para confirmar.');
  process.exit(1);
}

const dbUrl = process.env.DATABASE_URL ?? '';
if (!dbUrl.startsWith('file:')) throw new Error('DATABASE_URL debe ser un archivo SQLite (file:...)');
const rawPath = dbUrl.slice('file:'.length);
const dbPath = isAbsolute(rawPath) ? rawPath : resolve(process.cwd(), 'apps/api/prisma', rawPath);
if (!existsSync(dbPath)) throw new Error(`No existe la base de datos: ${dbPath}`);

/** Whether something listens on the app's port (same check as apps/api/src/cli/app-running.ts; when in doubt, "running"). */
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

const INITIAL_REASON = 'Inventario inicial (al limpiar la base de pruebas)';

/**
 * The kardex is deleted but each product keeps its stock: one INITIAL movement per product with stock, like the one the app
 * writes for a new product, so "stock = sum of its movements" still holds (M-10 of AUDITORIA.md). Signed by the first
 * active administrator (or the old system user when there is none yet).
 */
function rebuildInitialStock(db, now) {
  const signer =
    db.prepare(`SELECT id FROM "User" WHERE role = 'ADMIN' AND isActive = 1 AND username IS NOT NULL ORDER BY createdAt LIMIT 1`).get() ??
    db.prepare('SELECT id FROM "User" ORDER BY createdAt LIMIT 1').get();
  if (!signer) throw new Error('No hay ningún usuario para firmar los movimientos iniciales.');
  const products = db.prepare('SELECT id, stockOnHand FROM "Product" WHERE stockOnHand > 0').all();
  const insert = db.prepare(
    `INSERT INTO "StockMovement" (id, productId, type, quantity, signedDelta, stockBefore, stockAfter, reason, referenceType, userId, createdAt)
     VALUES (?, ?, 'INITIAL', ?, ?, 0, ?, ?, 'RESET', ?, ?)`,
  );
  for (const { id, stockOnHand } of products) insert.run(randomUUID(), id, stockOnHand, stockOnHand, stockOnHand, INITIAL_REASON, signer.id, now);
  return { count: products.length, signerId: signer.id };
}

/** Products whose stock does not match the sum of their movements (must be 0). */
const unmatchedStock = (db) =>
  db
    .prepare(
      'SELECT COUNT(*) AS n FROM "Product" p WHERE p.stockOnHand <> COALESCE((SELECT SUM(m.signedDelta) FROM "StockMovement" m WHERE m.productId = p.id), 0)',
    )
    .get().n;

// Children first (they point to their parents).
const TABLES = [
  'SaleLine',
  'SalePayment',
  'Sale',
  'PurchaseOrderLine',
  'PurchaseOrder',
  'StockMovement',
  'CashCloseLine',
  'CashDay',
  'CashEntry',
  'MonthClose',
  'AccountOpening',
  'Payable',
  'RecurringBill',
];
const SAFE_NAME = /^[A-Za-z0-9_]+$/;

const db = new DatabaseSync(dbPath);
db.exec('PRAGMA busy_timeout = 5000');
try {
  db.exec('BEGIN IMMEDIATE');
  const placeholders = TABLES.map(() => '?').join(',');
  const triggers = db.prepare(`SELECT name, sql FROM sqlite_master WHERE type = 'trigger' AND tbl_name IN (${placeholders})`).all(...TABLES);
  for (const { name } of triggers) {
    if (!SAFE_NAME.test(name)) throw new Error(`Nombre de trigger inesperado: ${name}`);
    db.exec(`DROP TRIGGER "${name}"`);
  }
  for (const table of TABLES) {
    const { changes } = db.prepare(`DELETE FROM "${table}"`).run();
    console.log(`${table}: ${changes} filas borradas`);
  }
  db.exec('UPDATE "CashSettings" SET "openingDate" = NULL');
  for (const { sql } of triggers) db.exec(sql);
  const back = db.prepare(`SELECT count(*) AS n FROM sqlite_master WHERE type = 'trigger' AND tbl_name IN (${placeholders})`).get(...TABLES);
  if (back.n !== triggers.length) throw new Error('No se pudieron recrear todos los triggers: se cancela todo.');

  // After the triggers are back, so the new movements pass their own checks (quantity > 0, stock never negative).
  const now = Date.now();
  const initial = rebuildInitialStock(db, now);
  const unmatched = unmatchedStock(db);
  if (unmatched !== 0) throw new Error(`${unmatched} productos no cuadran con su kardex: se cancela todo.`);
  db.prepare('INSERT INTO "AuditLog" (id, entity, entityId, action, userId, changes, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
    randomUUID(),
    'Database',
    'RESET',
    'RESET_OPERATIONAL_DATA',
    initial.signerId,
    JSON.stringify({ tables: TABLES, initialMovements: initial.count, via: 'scripts/reset-operational-data.mjs' }),
    now,
  );
  db.exec('COMMIT');
  console.log(`Listo. Triggers restaurados: ${triggers.length}. Stock inicial de ${initial.count} productos guardado en el kardex.`);
} catch (error) {
  try {
    db.exec('ROLLBACK');
  } catch {
    /* no open transaction */
  }
  throw error;
} finally {
  db.close();
}
