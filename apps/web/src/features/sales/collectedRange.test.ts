import { describe, expect, it } from 'vitest';
import { collectedRange } from './collectedRange';

describe('período de lo cobrado en «Ventas realizadas»', () => {
  const today = '2026-12-01';
  it('sin fechas es hoy; con una sola fecha se completa; al revés no pide nada', () => {
    expect(collectedRange('', '', today)).toEqual({ from: today, to: today });
    expect(collectedRange('2026-11-25', '', today)).toEqual({ from: '2026-11-25', to: today });
    expect(collectedRange('', '2026-11-28', today)).toEqual({ from: '2026-11-28', to: '2026-11-28' });
    expect(collectedRange('2026-11-20', '2026-11-30', today)).toEqual({ from: '2026-11-20', to: '2026-11-30' });
    expect(collectedRange('2026-11-30', '2026-11-20', today)).toBeNull();
  });
});
