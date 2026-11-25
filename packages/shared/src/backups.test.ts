import { describe, expect, it } from 'vitest';
import { autoBackupsToDelete, BACKUP_NAME_PATTERN, backupFileName, backupKindOf, DEFAULT_BACKUP_KEEP, parseBackupKeep } from './backups';

describe('nombre de una copia nueva', () => {
  it('lleva milisegundos: dos copias en el mismo segundo no chocan, y la app las reconoce', () => {
    const a = backupFileName('', new Date('2026-11-25T20:43:09.120Z'));
    const b = backupFileName('', new Date('2026-11-25T20:43:09.450Z'));
    expect(a).toBe('maxirepuestos-2026-11-25T20-43-09-120.db');
    expect(a).not.toBe(b);
    for (const [suffix, kind] of [
      ['', 'AUTO'],
      ['-manual', 'MANUAL'],
      ['-antes-de-restaurar', 'SAFETY'],
    ] as const) {
      const name = backupFileName(suffix);
      expect(BACKUP_NAME_PATTERN.test(name), name).toBe(true);
      expect(backupKindOf(name)).toBe(kind);
    }
  });
});

const auto = (day: number) => `maxirepuestos-2026-11-${String(day).padStart(2, '0')}T23-30-00.db`;

describe('BACKUP_KEEP (cuántas copias automáticas conservar)', () => {
  it('acepta un número entero desde 1', () => {
    expect(parseBackupKeep('7')).toEqual({ keep: 7, valid: true });
    expect(parseBackupKeep(' 45 ')).toEqual({ keep: 45, valid: true });
  });

  it('vacío o sin definir = 30 (lo normal, no es un error)', () => {
    expect(parseBackupKeep(undefined)).toEqual({ keep: DEFAULT_BACKUP_KEEP, valid: true });
    expect(parseBackupKeep('')).toEqual({ keep: DEFAULT_BACKUP_KEEP, valid: true });
  });

  it('un valor mal escrito NUNCA significa «borrar todo»: usa 30 y avisa', () => {
    for (const raw of ['0', 'abc', '-3', '2.5', 'treinta', '1e']) {
      expect(parseBackupKeep(raw), raw).toEqual({ keep: DEFAULT_BACKUP_KEEP, valid: false });
    }
  });
});

describe('copias automáticas que se borran', () => {
  const days = Array.from({ length: 10 }, (_, i) => auto(i + 1));

  it('conserva las más recientes y borra solo las automáticas viejas', () => {
    const names = [...days, 'maxirepuestos-2026-11-01T10-00-00-000-manual.db', 'maxirepuestos-2026-11-02T10-00-00-000-antes-de-restaurar.db', 'notas.txt'];
    expect(autoBackupsToDelete(names, 3, auto(10)).sort()).toEqual(days.slice(0, 7).sort());
  });

  it('nunca borra la copia recién creada, aunque el número a conservar sea inválido', () => {
    for (const keep of [0, -1, Number.NaN, 2.5]) {
      const deleted = autoBackupsToDelete(days, keep, auto(10));
      expect(deleted).not.toContain(auto(10));
      expect(deleted).toHaveLength(0); // falls back to keeping 30
    }
  });

  it('con menos copias que el límite no borra nada', () => {
    expect(autoBackupsToDelete(days, 30, auto(10))).toEqual([]);
  });
});
