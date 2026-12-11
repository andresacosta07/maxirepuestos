import { describe, expect, it } from 'vitest';
import { isBonusMonth, monthCloseSchema, monthExpenses, monthFirstDay, monthLastDay, monthUtility, ownerPayOf, shareOut, type MonthFigures } from './month';

const figures: MonthFigures = {
  productsProfit: 3_000_000,
  usedParts: 200_000,
  laborShop: 1_800_000,
  commissions: 150_000,
  expensesMisc: 120_000,
  expensesLunch: 260_000,
  expensesFees: 30_000,
  expensesBills: 1_900_000, // arriendo + servicios
  expensesFreight: 0,
  discrepancy: -40_000,
};

describe('utilidad del mes', () => {
  it('los fletes de la mercancía recibida son gasto del mes (2026-12-11)', () => {
    const withFreight = { ...figures, expensesFreight: 38_080 }; // flete 32.000 + IVA 19 %
    expect(monthExpenses(withFreight)).toBe(2_310_000 + 38_080);
    expect(monthUtility(withFreight)).toBe(monthUtility(figures) - 38_080);
  });

  it('ganancia de los repuestos + de segunda + mano de obra del taller − comisiones − gastos + descuadre', () => {
    expect(monthExpenses(figures)).toBe(2_310_000);
    expect(monthUtility(figures)).toBe(3_000_000 + 200_000 + 1_800_000 - 150_000 - 2_310_000 - 40_000); // 2.500.000
  });

  it('un mes con pérdida da utilidad negativa', () => {
    expect(monthUtility({ ...figures, productsProfit: 0, usedParts: 0, laborShop: 0 })).toBeLessThan(0);
  });
});

describe('cómo se reparte', () => {
  it('quedan 500.000 de inversión, se paga al vendedor y el excedente es de los dueños', () => {
    const utility = monthUtility(figures); // 2.500.000
    expect(shareOut(utility, 500_000)).toEqual({ kept: 500_000, distributable: 2_000_000 });
    expect(ownerPayOf(utility, 500_000, 600_000, 0)).toBe(1_400_000);
    expect(ownerPayOf(utility, 500_000, 600_000, 300_000)).toBe(1_100_000); // con bonificación (junio o diciembre)
  });

  it('no se puede pagar más de lo repartible', () => {
    expect(ownerPayOf(2_500_000, 500_000, 2_000_001, 0)).toBeNull();
    expect(ownerPayOf(2_500_000, 500_000, 1_500_000, 600_000)).toBeNull();
    expect(ownerPayOf(2_500_000, 500_000, 2_000_000, 0)).toBe(0);
  });

  it('si la utilidad no llega a la inversión, todo queda en el negocio y no hay nada que pagar; con pérdida tampoco', () => {
    expect(shareOut(300_000, 500_000)).toEqual({ kept: 300_000, distributable: 0 });
    expect(ownerPayOf(300_000, 500_000, 0, 0)).toBe(0);
    expect(ownerPayOf(300_000, 500_000, 1, 0)).toBeNull();
    expect(shareOut(-80_000, 500_000)).toEqual({ kept: 0, distributable: 0 });
  });
});

describe('meses', () => {
  it('la bonificación al mecánico es en junio y diciembre', () => {
    expect(['2026-06', '2026-12'].every(isBonusMonth)).toBe(true);
    expect(['2026-01', '2026-05', '2026-07', '2026-11'].some(isBonusMonth)).toBe(false);
  });

  it('primer y último día del mes (también febrero y fin de año)', () => {
    expect(monthFirstDay('2026-11')).toBe('2026-11-01');
    expect(monthLastDay('2026-11')).toBe('2026-11-30');
    expect(monthLastDay('2026-02')).toBe('2026-02-28');
    expect(monthLastDay('2028-02')).toBe('2028-02-29');
    expect(monthLastDay('2026-12')).toBe('2026-12-31');
  });
});

describe('validación del cierre', () => {
  it('cada pago lleva cuenta y valor entero mayor a 0; los dueños no repiten cuenta', () => {
    expect(monthCloseSchema.safeParse({ sellerPay: { accountId: 'a', amount: 600_000 }, owner: [{ accountId: 'b', amount: 1_000 }] }).success).toBe(true);
    expect(monthCloseSchema.parse({}).owner).toEqual([]);
    expect(monthCloseSchema.safeParse({ sellerPay: { accountId: 'a', amount: 0 } }).success).toBe(false);
    expect(monthCloseSchema.safeParse({ sellerPay: { amount: 5 } }).success).toBe(false);
    expect(
      monthCloseSchema.safeParse({
        owner: [
          { accountId: 'b', amount: 1 },
          { accountId: 'b', amount: 2 },
        ],
      }).success,
    ).toBe(false);
    expect(monthCloseSchema.safeParse({ extra: 1 }).success).toBe(false);
  });
});
