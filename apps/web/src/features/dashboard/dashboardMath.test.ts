import { describe, expect, it } from 'vitest';
import { compactCop, coverageTone, deltaTone, niceTicks, paceLabel, pointLabel, presetRange, rangeLabel } from './dashboardMath';

describe('rangos de fecha del tablero', () => {
  it('cada atajo cuenta hasta hoy (día de Bogotá)', () => {
    const today = '2026-12-15';
    expect(presetRange('month', today)).toEqual({ from: '2026-12-01', to: today });
    expect(presetRange('lastMonth', today)).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(presetRange('last7', today)).toEqual({ from: '2026-12-09', to: today });
    expect(presetRange('last30', today)).toEqual({ from: '2026-11-16', to: today });
    expect(presetRange('last90', today)).toEqual({ from: '2026-09-17', to: today });
    expect(presetRange('year', today)).toEqual({ from: '2026-01-01', to: today });
    expect(presetRange('lastMonth', '2027-01-03')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
  });
});

describe('números y etiquetas', () => {
  it('pesos en corto', () => {
    expect([0, 950, 25_000, 500_000, 1_250_000, 12_500_000, 2_100_000_000].map(compactCop)).toEqual([
      '$ 0',
      '$ 950',
      '$ 25 mil',
      '$ 500 mil',
      '$ 1,3 M',
      '$ 12,5 M',
      '$ 2,1 mil M',
    ]);
  });

  it('el eje usa números redondos que cubren el máximo', () => {
    expect(niceTicks(0)).toEqual([0, 1]);
    expect(niceTicks(950_000)).toEqual([0, 500_000, 1_000_000]);
    expect(niceTicks(3_800_000)).toEqual([0, 1_000_000, 2_000_000, 3_000_000, 4_000_000]);
    expect(niceTicks(173_000)).toEqual([0, 50_000, 100_000, 150_000, 200_000]);
  });

  it('etiquetas de las barras por día, semana y mes, y el rango en palabras', () => {
    expect(pointLabel({ from: '2026-12-01', to: '2026-12-01' }, 'DAY')).toBe('1 dic');
    expect(pointLabel({ from: '2026-12-07', to: '2026-12-13' }, 'WEEK')).toBe('7 dic – 13 dic');
    expect(pointLabel({ from: '2026-12-01', to: '2026-12-31' }, 'MONTH')).toBe('dic 2026');
    expect(rangeLabel('2026-12-01', '2026-12-01')).toBe('1 de diciembre de 2026');
    expect(rangeLabel('2026-12-01', '2026-12-28')).toBe('1 de diciembre de 2026 – 28 de diciembre de 2026');
  });

  it('tonos: el cambio y la urgencia de pedir', () => {
    expect([deltaTone(0.2), deltaTone(-0.1), deltaTone(0), deltaTone(null)]).toEqual(['ok', 'danger', 'muted', 'muted']);
    expect([coverageTone(0, 30), coverageTone(6, 30), coverageTone(10, 30), coverageTone(20, 30), coverageTone(null, 30)]).toEqual([
      'danger',
      'danger',
      'warn',
      'ok',
      'muted',
    ]);
  });

  it('el ritmo de venta en palabras', () => {
    expect([paceLabel(4), paceLabel(1.25), paceLabel(3 / 7), paceLabel(1 / 30), paceLabel(0)]).toEqual([
      '4 por día',
      '1,3 por día',
      '3 por semana',
      '1 cada 30 días',
      '—',
    ]);
  });
});
