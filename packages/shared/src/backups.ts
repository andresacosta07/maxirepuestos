import { z } from 'zod';

/** AUTO = made by the daily scheduled task; MANUAL = made by a person from the app; SAFETY = made automatically right before a restore. */
export const BACKUP_KINDS = ['AUTO', 'MANUAL', 'SAFETY'] as const;
export type BackupKind = (typeof BACKUP_KINDS)[number];

export const BACKUP_KIND_LABELS: Record<BackupKind, string> = {
  AUTO: 'Automática',
  MANUAL: 'Manual',
  SAFETY: 'Antes de restaurar',
};

/** File names of backups: only these are listed, downloaded or restored (nothing else in the folder, no paths). */
export const BACKUP_NAME_PATTERN = /^maxirepuestos-[0-9TZ-]{10,30}(-manual|-antes-de-restaurar)?\.db$/;

export function backupKindOf(name: string): BackupKind {
  if (name.endsWith('-manual.db')) return 'MANUAL';
  if (name.endsWith('-antes-de-restaurar.db')) return 'SAFETY';
  return 'AUTO';
}

/**
 * The file name of a new copy. With milliseconds, so two copies made in the same second (the daily task and a manual one)
 * never get the same name. '' = automatic copy.
 */
export const backupFileName = (suffix: '' | '-manual' | '-antes-de-restaurar' = '', now: Date = new Date()): string =>
  `maxirepuestos-${now.toISOString().replace(/[:.]/g, '-').slice(0, 23)}${suffix}.db`;

/** How many AUTOMATIC copies the daily backup keeps when BACKUP_KEEP is missing or invalid. */
export const DEFAULT_BACKUP_KEEP = 30;

/**
 * BACKUP_KEEP from .env must be a whole number >= 1. Anything else (0, text, decimals, negative) falls back to the default
 * and is reported as invalid: a typo must never mean "delete every copy". Empty/missing = the default (valid).
 */
export function parseBackupKeep(raw: string | undefined): { keep: number; valid: boolean } {
  if (raw === undefined || raw.trim() === '') return { keep: DEFAULT_BACKUP_KEEP, valid: true };
  const value = Number(raw.trim());
  return Number.isInteger(value) && value >= 1 ? { keep: value, valid: true } : { keep: DEFAULT_BACKUP_KEEP, valid: false };
}

/**
 * The AUTOMATIC copies to delete after a daily backup: all but the newest `keep`, and NEVER the one just created.
 * Manual copies and the "antes de restaurar" ones are never deleted automatically (nor other files in the folder).
 */
export function autoBackupsToDelete(names: readonly string[], keep: number, justCreated: string): string[] {
  const safeKeep = Number.isInteger(keep) && keep >= 1 ? keep : DEFAULT_BACKUP_KEEP;
  return names
    .filter((name) => BACKUP_NAME_PATTERN.test(name) && backupKindOf(name) === 'AUTO')
    .sort()
    .reverse() // the names carry the date: newest first
    .slice(safeKeep)
    .filter((name) => name !== justCreated);
}

/** The word the person types to confirm a restore (it replaces ALL the current data). */
export const RESTORE_CONFIRM_WORD = 'RESTAURAR';

export const backupNameSchema = z.string().regex(BACKUP_NAME_PATTERN, 'Copia no válida');
export const restoreSchema = z.object({ confirm: z.literal(RESTORE_CONFIRM_WORD, { message: `Escribe ${RESTORE_CONFIRM_WORD} para confirmar` }) }).strict();
export type RestoreInput = z.infer<typeof restoreSchema>;
