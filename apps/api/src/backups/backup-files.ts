import { existsSync, mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { BACKUP_NAME_PATTERN, backupKindOf, type BackupKind } from '@maxi/shared';

/** The project root (the folder that has "apps" and "package.json"), so paths do not depend on where the process was started. */
const ROOT = findRoot(__dirname);

function findRoot(from: string): string {
  let dir = from;
  while (dirname(dir) !== dir) {
    if (existsSync(join(dir, 'apps')) && existsSync(join(dir, 'package.json'))) return dir;
    dir = dirname(dir);
  }
  return process.cwd();
}

/** The SQLite file in use. DATABASE_URL is relative to apps/api/prisma (the same rule Prisma uses). */
export function databasePath(): string {
  const url = process.env.DATABASE_URL ?? '';
  if (!url.startsWith('file:')) throw new Error('DATABASE_URL debe ser un archivo SQLite (file:...)');
  const raw = url.slice('file:'.length);
  return isAbsolute(raw) ? raw : resolve(ROOT, 'apps/api/prisma', raw);
}

/** BACKUP_DIR (relative to the project root) or "backups". */
export function backupDir(): string {
  const dir = process.env.BACKUP_DIR ? resolve(ROOT, process.env.BACKUP_DIR) : join(ROOT, 'backups');
  mkdirSync(dir, { recursive: true });
  return dir;
}

/** A restore waiting for the next start (written by the API, applied by scripts/serve.mjs BEFORE the database is opened). */
export const pendingRestoreFile = (): string => join(resolve(databasePath(), '..'), 'restore-pending.json');
/** One line per restore that was applied (kept next to the backups; the database itself goes back in time). */
export const RESTORE_HISTORY_NAME = 'restauraciones.log';
export const restoreHistoryFile = (): string => join(backupDir(), RESTORE_HISTORY_NAME);

export interface BackupFile {
  name: string;
  kind: BackupKind;
  size: number;
  createdAt: string;
}

export function listBackups(): BackupFile[] {
  const dir = backupDir();
  return readdirSync(dir)
    .filter((name) => BACKUP_NAME_PATTERN.test(name))
    .map((name) => {
      const info = statSync(join(dir, name));
      return { name, kind: backupKindOf(name), size: info.size, createdAt: info.mtime.toISOString() };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** The full path of a listed backup; null when the name is not a backup of this folder (no other files, no paths). */
export function backupPath(name: string): string | null {
  if (!BACKUP_NAME_PATTERN.test(name)) return null;
  const path = join(backupDir(), name);
  return existsSync(path) ? path : null;
}

export const newBackupName = (suffix: '' | '-manual' | '-antes-de-restaurar'): string =>
  // With milliseconds: two copies made in the same second never get the same name.
  `maxirepuestos-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 23)}${suffix}.db`;

/**
 * Checks that a file really is a sound copy of THIS app's database before restoring it: SQLite says it is healthy and it has the
 * app's tables and migrations. Returns the problem, or null.
 */
export function inspectBackup(path: string): string | null {
  let db: DatabaseSync | null = null;
  try {
    // Only read here (quick_check and the list of tables never write to the copy).
    db = new DatabaseSync(path);
    const check = db.prepare('PRAGMA quick_check').get() as { quick_check?: string } | undefined;
    if (check?.quick_check !== 'ok') return 'La copia está dañada (SQLite no la reconoce como sana)';
    const tables = new Set((db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{ name: string }>).map((t) => t.name));
    for (const required of ['Product', 'User', '_prisma_migrations']) {
      if (!tables.has(required)) return 'El archivo no es una copia de MAXIREPUESTOS';
    }
    return null;
  } catch {
    return 'No se pudo abrir la copia';
  } finally {
    db?.close();
  }
}

export function readRestoreHistory(): string[] {
  const file = restoreHistoryFile();
  return existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).slice(-10).reverse() : [];
}
