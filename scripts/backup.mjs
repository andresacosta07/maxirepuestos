// Crea una copia consistente de la base SQLite con VACUUM INTO (segura aunque la app esté en uso).
// Uso: node --env-file=.env scripts/backup.mjs
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, unlinkSync } from 'node:fs';
import { resolve, join, isAbsolute, basename } from 'node:path';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';

const require = createRequire(resolve(process.cwd(), 'apps/api/package.json'));
const { PrismaClient } = require('@prisma/client');
// Las reglas de cuántas copias conservar viven en packages/shared (con pruebas); este script solo las aplica.
const { autoBackupsToDelete, backupFileName, parseBackupKeep } = require('@maxi/shared');

const { keep: KEEP_LAST, valid: keepIsValid } = parseBackupKeep(process.env.BACKUP_KEEP);
if (!keepIsValid) console.warn(`AVISO: BACKUP_KEEP="${process.env.BACKUP_KEEP}" no es un número entero desde 1; se conservan ${KEEP_LAST} copias automáticas.`);
const backupDir = resolve(process.env.BACKUP_DIR ?? 'backups');

// DATABASE_URL es relativa a apps/api/prisma (la misma regla que usa Prisma).
const dbUrl = process.env.DATABASE_URL ?? '';
if (!dbUrl.startsWith('file:')) throw new Error('DATABASE_URL debe ser un archivo SQLite (file:...)');
const rawPath = dbUrl.slice('file:'.length);
const dbPath = isAbsolute(rawPath) ? rawPath : resolve(process.cwd(), 'apps/api/prisma', rawPath);
if (!existsSync(dbPath)) throw new Error(`No existe la base de datos: ${dbPath}`);

/**
 * Revisa que la copia sirva: SQLite la reconoce como sana y tiene las tablas de la app. Es la misma revisión que hace la app con
 * las copias manuales (inspectBackup en apps/api/src/backups/backup-files.ts). Devuelve el problema, o null.
 * Una copia que no abre es peor que ninguna: da una falsa tranquilidad (B-16 de AUDITORIA.md).
 */
function inspectCopy(file) {
  let db = null;
  try {
    db = new DatabaseSync(file, { readOnly: true });
    if (db.prepare('PRAGMA quick_check').get()?.quick_check !== 'ok') return 'SQLite no la reconoce como sana';
    const tables = new Set(
      db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
        .all()
        .map((t) => t.name),
    );
    for (const required of ['Product', 'User', '_prisma_migrations']) {
      if (!tables.has(required)) return 'no tiene las tablas de MAXIREPUESTOS';
    }
    return null;
  } catch {
    return 'no se pudo abrir';
  } finally {
    db?.close();
  }
}

mkdirSync(backupDir, { recursive: true });

const target = join(backupDir, backupFileName());

const prisma = new PrismaClient();
try {
  // Parámetro enlazado (nunca texto concatenado en el SQL).
  await prisma.$executeRaw`VACUUM INTO ${target}`;
} finally {
  await prisma.$disconnect();
}

const problem = inspectCopy(target);
if (problem) {
  rmSync(target, { force: true });
  // No se borra ninguna copia vieja: si la nueva salió mal, las anteriores son las que sirven.
  console.error(`ERROR: la copia nueva no quedó bien (${problem}) y se borró. Las copias anteriores se conservan todas.`);
  process.exit(1);
}

console.log(`Backup creado y revisado: ${target} (${(statSync(target).size / 1024).toFixed(0)} KB)`);

// Conserva solo las copias AUTOMÁTICAS más recientes (nunca la recién hecha; las manuales y las «antes de restaurar» no se borran aquí).
for (const old of autoBackupsToDelete(readdirSync(backupDir), KEEP_LAST, basename(target))) {
  unlinkSync(join(backupDir, old));
  console.log(`Backup antiguo eliminado: ${old}`);
}

/**
 * Copia a la NUBE (opcional): si BACKUP_CLOUD_DIR apunta a una carpeta sincronizada (p. ej. Google Drive para escritorio), deja
 * allí la copia recién revisada y conserva en la nube las mismas BACKUP_KEEP copias automáticas más recientes. Solo la base de
 * datos: el .env (la llave de los PIN) se guarda a mano una sola vez, nunca lo copia este script.
 * La carpeta debe existir (si Drive no está abierto, no existe): en ese caso se avisa y el backup termina con error para que el
 * Programador de tareas lo marque, pero la copia local ya quedó hecha.
 */
const cloudDir = process.env.BACKUP_CLOUD_DIR?.trim();
if (cloudDir) {
  if (!existsSync(cloudDir)) {
    console.error(`ERROR: no se encontró la carpeta de la nube (${cloudDir}). ¿Está abierto Google Drive? La copia local sí quedó hecha.`);
    process.exit(1);
  }
  const cloudTarget = join(cloudDir, basename(target));
  copyFileSync(target, cloudTarget);
  if (statSync(cloudTarget).size !== statSync(target).size) {
    rmSync(cloudTarget, { force: true });
    console.error('ERROR: la copia en la nube quedó incompleta y se borró. La copia local sí quedó hecha.');
    process.exit(1);
  }
  console.log(`Copia subida a la nube: ${cloudTarget}`);
  for (const old of autoBackupsToDelete(readdirSync(cloudDir), KEEP_LAST, basename(cloudTarget))) {
    unlinkSync(join(cloudDir, old));
    console.log(`Copia antigua eliminada de la nube: ${old}`);
  }
}
