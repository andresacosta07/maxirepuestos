// Leaves the database "clean for testing": deletes sales, orders, stock movements, payables and cash closes.
// KEEPS products (with the stock they have now), catalogs (categories, brands, suppliers, positions, sides, locations),
// pricing rules, users and sessions, mechanics, payment accounts, settings, the audit log and the price history.
// The append-only triggers are dropped only inside ONE transaction and recreated before it ends.
// Usage (API stopped):  node --env-file=.env scripts/reset-operational-data.mjs --yes
import { existsSync } from 'node:fs';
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
  db.exec('COMMIT');
  console.log(`Listo. Triggers restaurados: ${triggers.length}.`);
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
