import { describe, expect, it } from 'vitest';
import { cashTransfersQuerySchema, joinTransfers, transferNote } from './transfers';

const e = (id: string, type: string, amount: number, groupId: string | null = null) => ({ id, type, amount, groupId });

describe('traslados: las dos patas son una sola fila', () => {
  it('une la que sale y la que entra en el lugar de la primera; lo demás queda igual', () => {
    const rows = joinTransfers([
      e('gasto', 'EXPENSE', -5_000),
      e('entra', 'TRANSFER', 50_000, 'g1'),
      e('sale', 'TRANSFER', -50_000, 'g1'),
      e('retiro', 'WITHDRAWAL', -1_000),
    ]);
    expect(rows.map((r) => (r.kind === 'entry' ? r.entry.id : `${r.from.id}→${r.to.id}`))).toEqual(['gasto', 'sale→entra', 'retiro']);
  });

  it('dos traslados distintos quedan en dos filas', () => {
    const rows = joinTransfers([e('a1', 'TRANSFER', -1, 'a'), e('b1', 'TRANSFER', -2, 'b'), e('a2', 'TRANSFER', 1, 'a'), e('b2', 'TRANSFER', 2, 'b')]);
    expect(rows.map((r) => r.kind === 'transfer' && [r.from.id, r.to.id])).toEqual([
      ['a1', 'a2'],
      ['b1', 'b2'],
    ]);
  });

  it('si a un traslado le falta una pata, se muestra suelto', () => {
    expect(joinTransfers([e('solo', 'TRANSFER', -1, 'g')])).toEqual([{ kind: 'entry', entry: e('solo', 'TRANSFER', -1, 'g') }]);
  });

  it('la nota automática no se repite; la escrita por la persona sí se muestra', () => {
    expect(transferNote('Traslado de Efectivo a Nequi Andres', 'Efectivo', 'Nequi Andres')).toBeNull();
    expect(transferNote('CONSIGNACIÓN DEL DÍA', 'Efectivo', 'Nequi Andres')).toBe('CONSIGNACIÓN DEL DÍA');
    expect(transferNote(null, 'Efectivo', 'Nequi Andres')).toBeNull();
  });

  it('el período va en orden y hasta un año', () => {
    expect(cashTransfersQuerySchema.safeParse({ from: '2026-12-01', to: '2026-12-31' }).success).toBe(true);
    expect(cashTransfersQuerySchema.safeParse({ from: '2026-12-02', to: '2026-12-01' }).success).toBe(false);
    expect(cashTransfersQuerySchema.safeParse({ from: '2025-01-01', to: '2026-12-01' }).success).toBe(false);
    expect(cashTransfersQuerySchema.safeParse({ from: '2026-12-01', to: '2026-12-01', extra: 1 }).success).toBe(false);
  });
});
