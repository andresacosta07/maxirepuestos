import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, describe, it } from 'node:test';
import { inspectBackup } from '../src/backups/backup-files';
import { OfflineRestoreError, restoreOffline } from '../src/backups/offline-restore';

/** The minimum a file needs to look like a MAXIREPUESTOS database (inspectBackup checks these tables). */
const SCHEMA = 'CREATE TABLE Product (name TEXT); CREATE TABLE User (id TEXT); CREATE TABLE _prisma_migrations (id TEXT);';

const names = (file: string): string[] => {
  const db = new DatabaseSync(file);
  try {
    return (db.prepare('SELECT name FROM Product ORDER BY name').all() as Array<{ name: string }>).map((row) => row.name);
  } finally {
    db.close();
  }
};

function createCopy(file: string, product: string): void {
  const db = new DatabaseSync(file);
  db.exec(SCHEMA);
  db.prepare('INSERT INTO Product (name) VALUES (?)').run(product);
  db.close();
}

/**
 * The app's database as the app leaves it when its window is closed: the last sale is still only in the -wal file
 * (WAL mode, not yet consolidated into the .db). The .db + -wal pair is copied while the writer is still open.
 */
function createLiveDatabase(file: string): void {
  const source = `${file}.origen`;
  const writer = new DatabaseSync(source);
  writer.exec('PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0;');
  writer.exec(SCHEMA);
  writer.exec('PRAGMA wal_checkpoint(TRUNCATE);'); // the tables are already in the .db, like in the real database
  writer.prepare('INSERT INTO Product (name) VALUES (?)').run('venta-ultima'); // only in the -wal
  copyFileSync(source, file);
  copyFileSync(`${source}-wal`, `${file}-wal`);
  writer.close();
  rmSync(source, { force: true });
}

describe('restaurar una copia con la app detenida (scripts/restore.ps1)', () => {
  let folder: string;
  before(() => {
    folder = mkdtempSync(join(tmpdir(), 'maxi-restore-'));
  });
  after(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const paths = (name: string) => {
    const dir = mkdtempSync(join(folder, `${name}-`));
    return { database: join(dir, 'maxirepuestos.db'), backupFolder: join(dir, 'backups'), source: join(dir, 'copia.db') };
  };

  it('guarda antes lo que había, INCLUIDA la última venta que solo estaba en el -wal, y luego pone la copia', () => {
    const p = paths('wal');
    createLiveDatabase(p.database);
    createCopy(p.source, 'de-la-copia');

    // What the old script did (copy only the .db) would have lost the last sale:
    const plainCopy = join(folder, 'solo-el-db.db');
    copyFileSync(p.database, plainCopy);
    assert.ok(!names(plainCopy).includes('venta-ultima'), 'el escenario de la prueba: la venta solo está en el -wal');

    const result = restoreOffline(p);

    assert.ok(result.safety && !result.rawSafety);
    assert.equal(inspectBackup(result.safety), null, 'la copia previa es una copia sana que la app puede restaurar');
    assert.match(result.safety, /-antes-de-restaurar\.db$/);
    assert.deepEqual(names(result.safety), ['venta-ultima'], 'la copia previa conserva la última venta');
    assert.equal(readdirSync(p.backupFolder).filter((name) => name.endsWith('-archivos')).length, 0, 'sin carpeta cruda sobrante');

    assert.equal(existsSync(`${p.database}-wal`), false, 'no queda un -wal viejo mezclado con la copia restaurada');
    assert.deepEqual(names(p.database), ['de-la-copia']);
    assert.match(readFileSync(join(p.backupFolder, 'restauraciones.log'), 'utf8'), /copia\.db por comandos/);
  });

  it('si la base actual está dañada, guarda sus archivos tal cual (.db y -wal) antes de restaurar', () => {
    const p = paths('danada');
    writeFileSync(p.database, 'esto no es una base de datos');
    writeFileSync(`${p.database}-wal`, 'tampoco esto');
    createCopy(p.source, 'de-la-copia');

    const result = restoreOffline(p);

    assert.ok(result.safety && result.rawSafety);
    assert.deepEqual(readdirSync(result.safety).sort(), ['maxirepuestos.db', 'maxirepuestos.db-wal']);
    assert.equal(readFileSync(join(result.safety, 'maxirepuestos.db'), 'utf8'), 'esto no es una base de datos');
    assert.equal(readFileSync(join(result.safety, 'maxirepuestos.db-wal'), 'utf8'), 'tampoco esto');
    assert.deepEqual(names(p.database), ['de-la-copia']);
  });

  it('no toca nada si la copia está dañada o no es de MAXIREPUESTOS', () => {
    const p = paths('mala');
    createCopy(p.database, 'lo-de-hoy');
    writeFileSync(p.source, 'no soy una copia');
    assert.throws(() => restoreOffline(p), OfflineRestoreError);

    const other = join(folder, 'otra-app.db');
    const db = new DatabaseSync(other);
    db.exec('CREATE TABLE Cosas (id TEXT)');
    db.close();
    assert.throws(() => restoreOffline({ ...p, source: other }), /no es una copia de MAXIREPUESTOS/);

    assert.deepEqual(names(p.database), ['lo-de-hoy'], 'la base actual sigue igual');
    assert.equal(existsSync(p.backupFolder), false, 'no se creó ninguna copia previa');
  });

  it('las sesiones que estaban abiertas en la fecha de la copia dejan de servir: todos vuelven a iniciar sesión', () => {
    const p = paths('sesiones');
    createCopy(p.database, 'lo-de-hoy');
    createCopy(p.source, 'de-la-copia');
    const copy = new DatabaseSync(p.source);
    copy.exec('CREATE TABLE "Session" (id TEXT, tokenHash TEXT)');
    copy.prepare('INSERT INTO "Session" (id, tokenHash) VALUES (?, ?)').run('s1', 'hash-de-una-sesion-vieja');
    copy.close();

    restoreOffline(p);

    const db = new DatabaseSync(p.database);
    try {
      assert.equal((db.prepare('SELECT COUNT(*) AS n FROM "Session"').get() as { n: number }).n, 0);
    } finally {
      db.close();
    }
    assert.deepEqual(names(p.database), ['de-la-copia'], 'el resto de la copia queda intacto');
  });

  it('no deja «restaurar» la base en uso sobre sí misma', () => {
    const p = paths('misma');
    createCopy(p.database, 'lo-de-hoy');
    assert.throws(() => restoreOffline({ ...p, source: p.database }), /base de datos en uso/);
    assert.deepEqual(names(p.database), ['lo-de-hoy']);
  });
});
