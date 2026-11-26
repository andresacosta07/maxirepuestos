// Deja la base «limpia para probar»: borra ventas, pedidos, movimientos de stock, cuentas por pagar y cierres de caja.
// CONSERVA los productos (con el stock que tienen: cada uno recibe un movimiento INITIAL nuevo para que su stock siga cuadrando
// con su kardex), las listas (categorías, marcas, proveedores, posiciones, lados, ubicaciones), las reglas de precios, los
// usuarios y sesiones, los mecánicos, las cuentas de pago, la configuración, la auditoría y el historial de precios.
// Los triggers de solo inserción se quitan únicamente dentro de UNA transacción y se vuelven a crear antes de que termine.
// Uso (con la API detenida):  node --env-file=.env scripts/reset-operational-data.mjs --yes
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

/** Si algo escucha en el puerto de la app (misma comprobación que apps/api/src/cli/app-running.ts; en caso de duda, «encendida»). */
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
 * Se borra el kardex pero cada producto conserva su stock: un movimiento INITIAL por cada producto con stock, igual al que
 * escribe la app con un producto nuevo, para que «stock = suma de sus movimientos» se siga cumpliendo (M-10 de AUDITORIA.md).
 * Lo firma el primer administrador activo (o el usuario viejo del sistema si todavía no hay ninguno).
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

/** Productos cuyo stock no cuadra con la suma de sus movimientos (debe ser 0). */
const unmatchedStock = (db) =>
  db
    .prepare(
      'SELECT COUNT(*) AS n FROM "Product" p WHERE p.stockOnHand <> COALESCE((SELECT SUM(m.signedDelta) FROM "StockMovement" m WHERE m.productId = p.id), 0)',
    )
    .get().n;

// Primero las tablas hijas (apuntan a sus tablas padre).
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

  // Después de recrear los triggers, para que los movimientos nuevos pasen sus propias reglas (cantidad > 0, stock nunca negativo).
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
