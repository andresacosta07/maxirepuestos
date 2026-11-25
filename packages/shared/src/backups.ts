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

/** The word the person types to confirm a restore (it replaces ALL the current data). */
export const RESTORE_CONFIRM_WORD = 'RESTAURAR';

export const backupNameSchema = z.string().regex(BACKUP_NAME_PATTERN, 'Copia no válida');
export const restoreSchema = z.object({ confirm: z.literal(RESTORE_CONFIRM_WORD, { message: `Escribe ${RESTORE_CONFIRM_WORD} para confirmar` }) }).strict();
export type RestoreInput = z.infer<typeof restoreSchema>;
