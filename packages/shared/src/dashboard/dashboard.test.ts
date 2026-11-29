import { describe, expect, it } from 'vitest';
import {
  categorySales,
  changePct,
  dashboardQuerySchema,
  granularityFor,
  inventoryValue,
  previousRange,
  productSales,
  rotation,
  salesKpis,
  salesSeries,
  type DashLine,
  type DashSale,
} from './index';

const part = (productId: string, categoryId: string, quantity: number, unitPrice: number, unitCost: number | null = 100_000): DashLine => ({
  type: 'PRODUCT',
  productId,
  categoryId,
  quantity,
  unitPrice,
  lineTotal: quantity * unitPrice,
  unitCost,
});
const sale = (day: string, lines: DashLine[], extra: Partial<DashSale> = {}): DashSale => {
  const total = lines.reduce((s, l) => s + l.lineTotal, 0);
  return { day, total, paidTotal: total, laborTotal: 0, mechanicTotal: 0, commission: 0, lines, ...extra };
};
const labor = (amount: number): DashLine => ({
  type: 'LABOR',
  productId: null,
  categoryId: null,
  quantity: 1,
  unitPrice: amount,
  lineTotal: amount,
  unitCost: null,
});

describe('valor de la mercancía', () => {
  it('suma unidades × bruto, × costo con IVA y × precio de venta, por categoría (de más a menos valor)', () => {
    const value = inventoryValue([
      { categoryId: 'amo', categoryName: 'AMORTIGUADORES', units: 2, costGross: 100_000, costWithIva: 119_000, salePrice: 173_000 },
      { categoryId: 'pun', categoryName: 'PUNTAS', units: 5, costGross: 10_000, costWithIva: 11_900, salePrice: 17_000 },
      { categoryId: 'pun', categoryName: 'PUNTAS', units: 0, costGross: 99_999, costWithIva: 99_999, salePrice: 99_999 }, // sin unidades: no cuenta
      { categoryId: 'amo', categoryName: 'AMORTIGUADORES', units: 1, costGross: null, costWithIva: null, salePrice: 50_000 }, // sin costo
    ]);
    expect(value).toMatchObject({
      products: 3,
      units: 8,
      grossValue: 200_000 + 50_000,
      costValue: 238_000 + 59_500,
      saleValue: 346_000 + 85_000 + 50_000,
      potentialProfit: 481_000 - 297_500,
      missingCost: 1,
    });
    expect(value.byCategory.map((c) => [c.categoryName, c.units, c.saleValue])).toEqual([
      ['AMORTIGUADORES', 3, 396_000],
      ['PUNTAS', 5, 85_000],
    ]);
  });
});

describe('indicadores de ventas', () => {
  const sales = [
    sale('2026-12-01', [part('p1', 'amo', 2, 173_000), labor(80_001)], { total: 426_001, paidTotal: 300_000, laborTotal: 80_001, mechanicTotal: 40_000 }),
    sale('2026-12-02', [part('p2', 'pun', 3, 17_000, 11_900)]),
  ];

  it('sin categoría: la venta completa, con la misma utilidad del cierre de mes (repuestos + mano de obra del taller)', () => {
    expect(salesKpis(sales)).toEqual({
      revenue: 426_001 + 51_000,
      profit: 2 * 73_000 + 40_001 + 3 * 5_100,
      marginPct: (146_000 + 40_001 + 15_300) / 477_001,
      salesCount: 2,
      avgTicket: Math.round(477_001 / 2),
      unitsSold: 5,
      productsRevenue: 346_000 + 51_000,
      labor: 80_001,
      usedParts: 0,
      receivable: 126_001,
      commissions: 0,
    });
  });

  it('con una categoría: solo las líneas de sus repuestos (la mano de obra no se reparte por categoría)', () => {
    expect(salesKpis(sales, 'amo')).toMatchObject({ revenue: 346_000, profit: 146_000, salesCount: 1, unitsSold: 2, labor: 0, receivable: 0 });
    expect(salesKpis([], 'amo')).toMatchObject({ revenue: 0, marginPct: null, avgTicket: null });
  });

  it('cambio contra el período anterior y el período anterior de la misma duración', () => {
    expect(changePct(150, 100)).toBe(0.5);
    expect(changePct(50, 100)).toBe(-0.5);
    expect(changePct(10, 0)).toBeNull();
    expect(previousRange('2026-12-01', '2026-12-31')).toEqual({ from: '2026-10-31', to: '2026-11-30' });
    expect(previousRange('2026-12-05', '2026-12-05')).toEqual({ from: '2026-12-04', to: '2026-12-04' });
  });
});

describe('ventas en el tiempo', () => {
  it('por día rellena los días sin ventas con 0', () => {
    const series = salesSeries([sale('2026-12-02', [part('p1', 'amo', 1, 50_000, 40_000)])], '2026-12-01', '2026-12-03', 'DAY');
    expect(series.map((p) => [p.from, p.revenue, p.profit, p.salesCount])).toEqual([
      ['2026-12-01', 0, 0, 0],
      ['2026-12-02', 50_000, 10_000, 1],
      ['2026-12-03', 0, 0, 0],
    ]);
  });

  it('por semana (de lunes a domingo, recortada al rango) y por mes', () => {
    // 2026-12-01 es martes: la primera semana va del martes al domingo 6.
    const weeks = salesSeries([sale('2026-12-07', [part('p1', 'amo', 1, 10_000, 0)])], '2026-12-01', '2026-12-14', 'WEEK');
    expect(weeks.map((p) => [p.from, p.to, p.revenue])).toEqual([
      ['2026-12-01', '2026-12-06', 0],
      ['2026-12-07', '2026-12-13', 10_000],
      ['2026-12-14', '2026-12-14', 0],
    ]);
    const months = salesSeries([], '2026-11-20', '2027-01-05', 'MONTH');
    expect(months.map((p) => [p.from, p.to])).toEqual([
      ['2026-11-20', '2026-11-30'],
      ['2026-12-01', '2026-12-31'],
      ['2027-01-01', '2027-01-05'],
    ]);
    expect([granularityFor(31), granularityFor(62), granularityFor(63), granularityFor(184), granularityFor(185)]).toEqual([
      'DAY',
      'DAY',
      'WEEK',
      'WEEK',
      'MONTH',
    ]);
  });
});

describe('por producto y por categoría', () => {
  const sales = [
    sale('2026-12-01', [part('p1', 'amo', 2, 173_000), part('p2', 'amo', 1, 200_000)]),
    sale('2026-12-02', [part('p1', 'amo', 1, 173_000), part('p3', 'pun', 6, 17_000, 11_900)]),
  ];

  it('los más vendidos en unidades, con su plata y su utilidad', () => {
    expect(productSales(sales).map((p) => [p.productId, p.units, p.revenue, p.profit])).toEqual([
      ['p3', 6, 102_000, 30_600],
      ['p1', 3, 519_000, 219_000],
      ['p2', 1, 200_000, 100_000],
    ]);
    expect(productSales(sales, 'amo').map((p) => p.productId)).toEqual(['p1', 'p2']);
  });

  it('cada categoría con su repuesto estrella, de más a menos vendida en plata', () => {
    expect(categorySales(productSales(sales)).map((c) => [c.categoryId, c.units, c.revenue, c.topProductId, c.topUnits])).toEqual([
      ['amo', 4, 719_000, 'p1', 3],
      ['pun', 6, 102_000, 'p3', 6],
    ]);
  });
});

describe('cuánto pedir según lo que se vende', () => {
  it('cubre los días pedidos descontando stock y lo que ya viene en camino', () => {
    // 10 vendidas en 30 días = 1 cada 3 días; para 30 días hacen falta 10.
    expect(rotation({ unitsSold: 10, days: 30, stock: 2, onOrder: 3, coverDays: 30 })).toEqual({ perDay: 10 / 30, coverageDays: 6, suggested: 5 });
    // Para 15 días: 5 → con 2 en stock y 3 en camino no falta nada.
    expect(rotation({ unitsSold: 10, days: 30, stock: 2, onOrder: 3, coverDays: 15 }).suggested).toBe(0);
    // Redondea hacia arriba: 1 vendida en 30 días, para 45 días = 1,5 → 2.
    expect(rotation({ unitsSold: 1, days: 30, stock: 0, onOrder: 0, coverDays: 45 })).toMatchObject({ coverageDays: 0, suggested: 2 });
  });

  it('sin ventas no se sugiere nada (no hay ritmo con qué calcular)', () => {
    expect(rotation({ unitsSold: 0, days: 30, stock: 0, onOrder: 0, coverDays: 30 })).toEqual({ perDay: 0, coverageDays: null, suggested: 0 });
  });
});

describe('filtros del tablero', () => {
  it('fechas en orden, hasta un año y días de cobertura entre 7 y 120 (30 por defecto)', () => {
    expect(dashboardQuerySchema.parse({ from: '2026-12-01', to: '2026-12-31' })).toEqual({ from: '2026-12-01', to: '2026-12-31', coverDays: 30 });
    expect(dashboardQuerySchema.parse({ from: '2026-12-01', to: '2026-12-31', coverDays: '45', categoryId: 'x' }).coverDays).toBe(45);
    expect(dashboardQuerySchema.safeParse({ from: '2026-12-31', to: '2026-12-01' }).success).toBe(false);
    expect(dashboardQuerySchema.safeParse({ from: '2025-01-01', to: '2026-12-31' }).success).toBe(false);
    expect(dashboardQuerySchema.safeParse({ from: '2026-12-01', to: '2026-12-31', coverDays: '500' }).success).toBe(false);
    expect(dashboardQuerySchema.safeParse({ from: '2026-12-01', to: '2026-12-31', otro: '1' }).success).toBe(false);
  });
});
