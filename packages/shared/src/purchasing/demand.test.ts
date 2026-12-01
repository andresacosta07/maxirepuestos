import { describe, expect, it } from 'vitest';
import { RECENT_DEMAND_DAYS, lastConsumption, recentDemandSince } from './demand';

describe('demanda reciente en «Por pedir»', () => {
  it('la ventana es de 60 días hacia atrás', () => {
    expect(RECENT_DEMAND_DAYS).toBe(60);
    expect(recentDemandSince(new Date('2026-12-31T12:00:00.000Z')).toISOString()).toBe('2026-11-01T12:00:00.000Z');
  });

  it('toma la última salida de cada producto y no cuenta las ventas anuladas', () => {
    const at = (day: string) => new Date(`2026-12-${day}T15:00:00.000Z`);
    const last = lastConsumption(
      [
        { productId: 'a', createdAt: at('02'), referenceType: 'SALE', referenceId: 's1' },
        { productId: 'a', createdAt: at('05'), referenceType: 'SALE', referenceId: 's2' },
        { productId: 'b', createdAt: at('03'), referenceType: null, referenceId: null }, // salida manual
        { productId: 'c', createdAt: at('04'), referenceType: 'SALE', referenceId: 'anulada' },
      ],
      new Set(['anulada']),
    );
    expect(last.get('a')).toEqual(at('05'));
    expect(last.get('b')).toEqual(at('03'));
    expect(last.has('c')).toBe(false);
  });
});
