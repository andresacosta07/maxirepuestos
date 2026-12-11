import { describe, expect, it } from 'vitest';
import { totalProfit, savedSaleProfit } from '../sales/profit';
import { monthUtility } from './month';
import { buildProfitDetail, dayUtility, periodFigures, type PeriodExpenses, type ProfitSale, type ProfitSaleLine } from './profit-detail';

const line = (over: Partial<ProfitSaleLine> & Pick<ProfitSaleLine, 'type' | 'unitPrice'>): ProfitSaleLine => {
  const quantity = over.quantity ?? 1;
  return { name: 'LÍNEA', detail: null, listPrice: null, mechanicShare: 0, unitCost: null, lineTotal: over.unitPrice * quantity, quantity, ...over };
};

// Una venta del taller con todo: inventario (con y sin costo), segunda, por fuera y mano de obra con peso impar; queda a crédito.
const shop: ProfitSale = {
  id: 's1',
  code: 'VEN-000001',
  total: 30_000 * 2 + 50_000 + 40_000 + 120_000 + 80_001,
  paidTotal: 100_000,
  laborTotal: 80_001,
  mechanicTotal: 40_000,
  commission: 0,
  lines: [
    line({ type: 'PRODUCT', name: 'BIELETAS · SPARK', detail: 'TRW 123', quantity: 2, unitPrice: 30_000, unitCost: 14_755, listPrice: 32_000 }),
    line({ type: 'PRODUCT', name: 'TOPES · AVEO', unitPrice: 50_000, unitCost: null, listPrice: 50_000 }),
    line({ type: 'USED_PART', name: 'RÓTULA USADA', unitPrice: 40_000 }),
    line({ type: 'OUTSIDE_PART', name: 'SOPORTE MOTOR', detail: 'Comprado con Efectivo', unitPrice: 120_000, unitCost: 100_000 }),
    line({ type: 'LABOR', name: 'MANO DE OBRA', detail: 'DAVID', unitPrice: 80_001, mechanicShare: 40_000 }),
  ],
};
// Una venta de Mercado Libre, pagada completa.
const marketplace: ProfitSale = {
  id: 's2',
  code: 'VEN-000002',
  total: 200_000,
  paidTotal: 200_000,
  laborTotal: 0,
  mechanicTotal: 0,
  commission: 28_000,
  lines: [line({ type: 'PRODUCT', name: 'AMORTIGUADOR', unitPrice: 200_000, unitCost: 119_000, listPrice: 200_000 })],
};

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

describe('ganancia línea por línea (cierre del día)', () => {
  const detail = buildProfitDetail([shop, marketplace]);

  it('cada tipo de ganancia con sus líneas: lo cobrado, lo que se descuenta y lo que queda', () => {
    expect(detail.lines.PRODUCT.map((l) => [l.saleCode, l.sold, l.cost, l.profit, l.listPrice])).toEqual([
      ['VEN-000001', 60_000, 29_510, 30_490, 32_000],
      ['VEN-000001', 50_000, null, 50_000, 50_000], // sin costo guardado: todo cuenta como ganancia
      ['VEN-000002', 200_000, 119_000, 81_000, 200_000],
    ]);
    expect(detail.lines.USED_PART.map((l) => [l.sold, l.cost, l.profit])).toEqual([[40_000, 0, 40_000]]);
    expect(detail.lines.OUTSIDE_PART.map((l) => [l.sold, l.cost, l.profit, l.detail])).toEqual([[120_000, 100_000, 20_000, 'Comprado con Efectivo']]);
    // La mitad del mecánico se descuenta; el peso impar queda en el taller.
    expect(detail.lines.LABOR.map((l) => [l.sold, l.cost, l.profit, l.listPrice])).toEqual([[80_001, 40_000, 40_001, null]]);
    expect(detail.commissions).toEqual([{ saleId: 's2', saleCode: 'VEN-000002', total: 200_000, amount: 28_000 }]);
    expect(detail.salesCount).toBe(2);
  });

  it('marca las líneas de una venta que quedó a crédito (su ganancia cuenta igual)', () => {
    expect(detail.lines.PRODUCT.map((l) => l.onCredit)).toEqual([true, true, false]);
  });

  it('las líneas suman EXACTAMENTE los totales de la fórmula única (la misma del cierre de mes)', () => {
    const totals = totalProfit([shop, marketplace].map(savedSaleProfit));
    expect(detail.totals).toEqual(totals);
    expect(sum(detail.lines.PRODUCT.map((l) => l.profit))).toBe(totals.productsProfit);
    expect(sum(detail.lines.USED_PART.map((l) => l.profit))).toBe(totals.usedParts);
    expect(sum(detail.lines.OUTSIDE_PART.map((l) => l.profit))).toBe(totals.outsideParts);
    expect(sum(detail.lines.LABOR.map((l) => l.profit))).toBe(totals.laborShop);
    expect(sum(detail.commissions.map((c) => c.amount))).toBe(totals.commission);
    // Lo cobrado de todas las líneas es lo vendido.
    const sold = sum(Object.values(detail.lines).flatMap((lines) => lines.map((l) => l.sold)));
    expect(sold).toBe(shop.total + marketplace.total);
  });

  it('sin ventas: todo en cero', () => {
    const empty = buildProfitDetail([]);
    expect(empty.totals.real).toBe(0);
    expect(Object.values(empty.lines).every((lines) => lines.length === 0)).toBe(true);
    expect(empty.commissions).toEqual([]);
  });
});

describe('utilidad del día (la misma fórmula del mes)', () => {
  const totals = buildProfitDetail([shop, marketplace]).totals;
  const expenses: PeriodExpenses = {
    expensesMisc: 2_000,
    expensesLunch: 10_000,
    expensesFees: 5_000,
    expensesBills: 150_000,
    expensesFreight: 0,
    discrepancy: -3_000,
  };

  it('los repuestos comprados por fuera van con los de segunda y su compra no es gasto', () => {
    const figures = periodFigures(totals, expenses);
    expect(figures.usedParts).toBe(40_000 + 20_000);
    expect(figures.commissions).toBe(28_000);
  });

  it('día cerrado: es la utilidad del mes con las cifras del día', () => {
    expect(dayUtility(totals, expenses)).toBe(monthUtility(periodFigures(totals, expenses)));
    expect(dayUtility(totals, expenses)).toBe(totals.gross - 28_000 - 2_000 - 10_000 - 5_000 - 150_000 - 3_000);
  });

  it('día abierto: suma el almuerzo y el descuadre que guardará el cierre', () => {
    const closed = dayUtility(totals, expenses);
    expect(dayUtility(totals, expenses, { lunch: 20_000, discrepancy: 0 })).toBe(closed - 20_000);
    expect(dayUtility(totals, expenses, { lunch: 0, discrepancy: 5_000 })).toBe(closed + 5_000);
    expect(dayUtility(totals, expenses, { lunch: 10_000, discrepancy: -1_000 })).toBe(closed - 11_000);
  });
});
