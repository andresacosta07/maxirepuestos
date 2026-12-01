import { describe, expect, it } from 'vitest';
import { lastExitLabel, splitByDemand } from './demand';

describe('«Por pedir»: ventas recientes y agotados de antes', () => {
  it('cada producto queda en un solo subgrupo', () => {
    const rows = [{ item: { id: 'a', recentDemand: true } }, { item: { id: 'b', recentDemand: false } }, { item: { id: 'c', recentDemand: true } }];
    const { recent, earlier } = splitByDemand(rows);
    expect(recent.map((r) => r.item.id)).toEqual(['a', 'c']);
    expect(earlier.map((r) => r.item.id)).toEqual(['b']);
  });

  it('dice hace cuánto fue la última venta o salida, en días de Bogotá', () => {
    const now = new Date('2026-12-10T15:00:00.000Z'); // 10 a. m. en Bogotá
    expect(lastExitLabel('2026-12-10T13:00:00.000Z', now)).toBe('Salió hoy');
    expect(lastExitLabel('2026-12-10T03:00:00.000Z', now)).toBe('Salió ayer'); // 10 p. m. del 9 en Bogotá
    expect(lastExitLabel('2026-11-28T15:00:00.000Z', now)).toBe('Salió hace 12 días');
  });
});
