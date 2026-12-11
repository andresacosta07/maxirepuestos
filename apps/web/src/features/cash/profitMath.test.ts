import { describe, expect, it } from 'vitest';
import type { DayProfit, ProfitLine } from '@maxi/shared';
import { changedListPrice, firstProfitType, kindCount, kindTotal, lineTotals, markupOf } from './profitMath';

const line = (over: Partial<ProfitLine> = {}): ProfitLine => ({
  saleId: 's1',
  saleCode: 'VEN-000001',
  onCredit: false,
  name: 'BIELETAS · SPARK',
  detail: null,
  quantity: 1,
  sold: 30_000,
  listPrice: null,
  cost: 15_000,
  profit: 15_000,
  ...over,
});

const totals = { productsProfit: 1, usedParts: 2, outsideParts: 3, laborShop: 4, commission: 0, gross: 10, real: 10 };
const profit = (lines: Partial<DayProfit['lines']>): DayProfit => ({
  lines: { PRODUCT: [], USED_PART: [], OUTSIDE_PART: [], LABOR: [], ...lines },
  commissions: [],
  totals,
  salesCount: 1,
  expenses: { expensesMisc: 0, expensesLunch: 0, expensesFees: 0, expensesBills: 0, expensesFreight: 0, discrepancy: 0 },
});

describe('ganancia del día en la pantalla', () => {
  it('cada tarjeta toma su total de la fórmula única', () => {
    expect([kindTotal(totals, 'PRODUCT'), kindTotal(totals, 'USED_PART'), kindTotal(totals, 'OUTSIDE_PART'), kindTotal(totals, 'LABOR')]).toEqual([1, 2, 3, 4]);
  });

  it('se abre primero el primer tipo que tuvo ventas (el inventario si no hubo ninguna)', () => {
    expect(firstProfitType(profit({}))).toBe('PRODUCT');
    expect(firstProfitType(profit({ LABOR: [line()] }))).toBe('LABOR');
    expect(firstProfitType(profit({ OUTSIDE_PART: [line()], LABOR: [line()] }))).toBe('OUTSIDE_PART');
  });

  it('la fila de totales: un repuesto sin costo cuenta 0 de costo', () => {
    const lines = [line({ quantity: 2, sold: 60_000, cost: 29_510, profit: 30_490 }), line({ sold: 50_000, cost: null, profit: 50_000 })];
    expect(lineTotals(lines)).toEqual({ quantity: 3, sold: 110_000, cost: 29_510, profit: 80_490 });
    expect(lineTotals([])).toEqual({ quantity: 0, sold: 0, cost: 0, profit: 0 });
  });

  it('las tarjetas cuentan unidades de repuestos y trabajos de mano de obra', () => {
    const lines = [line({ quantity: 2 }), line({ quantity: 1 })];
    expect(kindCount('PRODUCT', lines)).toBe(3);
    expect(kindCount('LABOR', lines)).toBe(2);
  });

  it('avisa si el repuesto se vendió a otro precio que el del sistema', () => {
    expect(changedListPrice(line({ quantity: 2, sold: 60_000, listPrice: 32_000 }))).toBe(32_000);
    expect(changedListPrice(line({ quantity: 2, sold: 64_000, listPrice: 32_000 }))).toBeNull();
    expect(changedListPrice(line({ listPrice: null }))).toBeNull();
  });

  it('la utilidad sobre el costo, como al vender; sin costo no hay porcentaje', () => {
    expect(markupOf(line({ sold: 150_000, cost: 119_000 }))).toBeCloseTo(31_000 / 119_000);
    expect(markupOf(line({ cost: null }))).toBeNull();
    expect(markupOf(line({ cost: 0 }))).toBeNull();
  });
});
