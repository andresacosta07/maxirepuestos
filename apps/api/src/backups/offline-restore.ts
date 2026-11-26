import { appendFileSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { inspectBackup, newBackupName, RESTORE_HISTORY_NAME } from './backup-files';

export class OfflineRestoreError extends Error {}

export interface OfflineRestorePaths {
  /** The copy to bring back. */
  source: string;
  /** The database file the app uses (from DATABASE_URL). */
  database: string;
  /** Where the safety copy and the restore history go (BACKUP_DIR). */
  backupFolder: string;
}

export interface OfflineRestoreResult {
  /** Where the data that was there before is kept (a .db the app can restore, or a folder with the raw files). */
  safety: string | null;
  /** true = the safety copy is a raw copy of the files because SQLite could not read the current database. */
  rawSafety: boolean;
}

const SQLITE_SIDE_FILES = ['-wal', '-shm'] as const;

/**
 * Restores a copy WITH THE APP STOPPED (scripts/restore.ps1), for when the app does not start.
 * Unlike a plain file copy, nothing recent is lost: the last sales may still be only in the "-wal" side file, so the safety copy
 * is made by SQLite itself (VACUUM INTO reads the -wal too). If SQLite cannot read the current database (damaged), the untouched
 * .db, -wal and -shm files are kept in a folder instead. Only then are the side files removed and the copy put in place.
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
 * Saves what is there now, including what is still only in the -wal file. The ORIGINAL files are never opened with SQLite
 * (opening a damaged database can make SQLite delete its -wal): they are copied untouched first, and SQLite works on a second copy.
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
 * A restored copy carries the sessions that were open on its date: they must not work again, everyone signs in again
 * (scripts/serve.mjs does the same for a restore requested from the app).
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

/** Copies the .db and its side files (as they are) into a folder; returns the path of the copied .db. */
function copyDatabaseFiles(database: string, folder: string): string {
  mkdirSync(folder, { recursive: true });
  for (const suffix of ['', ...SQLITE_SIDE_FILES]) {
    const file = `${database}${suffix}`;
    if (existsSync(file)) copyFileSync(file, join(folder, basename(file)));
  }
  return join(folder, basename(database));
}

/** A clean single-file copy made by SQLite itself (it reads the -wal too). false = SQLite cannot read the database. */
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
