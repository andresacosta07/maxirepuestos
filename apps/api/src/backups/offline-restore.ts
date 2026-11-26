import { appendFileSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { inspectBackup, newBackupName, RESTORE_HISTORY_NAME } from './backup-files';

export class OfflineRestoreError extends Error {}

export interface OfflineRestorePaths {
  /** La copia que se va a poner. */
  source: string;
  /** El archivo de base de datos que usa la app (de DATABASE_URL). */
  database: string;
  /** Dónde quedan la copia previa y el historial de restauraciones (BACKUP_DIR). */
  backupFolder: string;
}

export interface OfflineRestoreResult {
  /** Dónde quedó lo que había antes (un .db que la app puede restaurar, o una carpeta con los archivos tal cual). */
  safety: string | null;
  /** true = la copia previa son los archivos tal cual, porque SQLite no pudo leer la base actual. */
  rawSafety: boolean;
}

const SQLITE_SIDE_FILES = ['-wal', '-shm'] as const;

/**
 * Restaura una copia CON LA APP DETENIDA (scripts/restore.ps1), para cuando la app no arranca.
 * A diferencia de copiar el archivo, no se pierde nada reciente: las últimas ventas pueden estar todavía solo en el archivo
 * auxiliar «-wal», así que la copia previa la hace SQLite mismo (VACUUM INTO también lee el -wal). Si SQLite no puede leer la
 * base actual (dañada), se guardan intactos sus archivos .db, -wal y -shm en una carpeta. Solo entonces se borran los
 * archivos auxiliares y se pone la copia.
 */
export function restoreOffline({ source, database, backupFolder }: OfflineRestorePaths): OfflineRestoreResult {
  if (resolve(source).toLowerCase() === resolve(database).toLowerCase()) {
    throw new OfflineRestoreError('Esa es la base de datos en uso, no una copia.');
  }
  const problem = inspectBackup(source);
  if (problem) throw new OfflineRestoreError(problem);

  mkdirSync(backupFolder, { recursive: true });
  const saved = existsSync(database) ? keepCurrent(database, backupFolder) : { safety: null, rawSafety: false };

  for (const side of SQLITE_SIDE_FILES) rmSync(`${database}${side}`, { force: true });
  copyFileSync(source, database);
  closeAllSessions(database);

  const before = saved.safety ? basename(saved.safety) : 'no había base';
  appendFileSync(join(backupFolder, RESTORE_HISTORY_NAME), `${new Date().toISOString()} · se restauró ${basename(source)} por comandos (copia previa: ${before})\n`);
  return saved;
}

/**
 * Guarda lo que hay ahora, incluido lo que solo está en el archivo -wal. Los archivos ORIGINALES nunca se abren con SQLite
 * (abrir una base dañada puede hacer que SQLite borre su -wal): primero se copian intactos y SQLite trabaja sobre otra copia.
 */
function keepCurrent(database: string, backupFolder: string): OfflineRestoreResult {
  const target = join(backupFolder, newBackupName('-antes-de-restaurar'));
  const raw = copyDatabaseFiles(database, target.replace(/\.db$/, '-archivos'));
  const work = mkdtempSync(join(tmpdir(), 'maxi-restore-'));
  try {
    if (vacuumInto(copyDatabaseFiles(database, work), target)) {
      rmSync(dirname(raw), { recursive: true, force: true }); // the .db copy already has everything
      return { safety: target, rawSafety: false };
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  rmSync(target, { force: true });
  return { safety: dirname(raw), rawSafety: true };
}

/**
 * Una copia restaurada trae las sesiones que estaban abiertas en su fecha: no deben volver a servir, todos inician sesión de
 * nuevo (scripts/serve.mjs hace lo mismo cuando la restauración se pide desde la app).
 */
export function closeAllSessions(database: string): void {
  const db = new DatabaseSync(database);
  try {
    const hasSessions = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'Session'").get();
    if (hasSessions) db.exec('DELETE FROM "Session"');
  } finally {
    db.close();
  }
}

/** Copia el .db y sus archivos auxiliares (tal cual) a una carpeta; devuelve la ruta del .db copiado. */
function copyDatabaseFiles(database: string, folder: string): string {
  mkdirSync(folder, { recursive: true });
  for (const suffix of ['', ...SQLITE_SIDE_FILES]) {
    const file = `${database}${suffix}`;
    if (existsSync(file)) copyFileSync(file, join(folder, basename(file)));
  }
  return join(folder, basename(database));
}

/** Una copia limpia en un solo archivo hecha por SQLite (también lee el -wal). false = SQLite no puede leer la base. */
function vacuumInto(file: string, target: string): boolean {
  try {
    const db = new DatabaseSync(file);
    try {
      db.prepare('VACUUM INTO ?').run(target); // a bound parameter, never text concatenated into SQL
    } finally {
      db.close();
    }
    return inspectBackup(target) === null;
  } catch {
    return false;
  }
}
