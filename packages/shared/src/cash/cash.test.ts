import { describe, expect, it } from 'vitest';
import {
  CASH_ENTRY_TYPES,
  addDays,
  bogotaDay,
  cashCloseSchema,
  cashEntryCreateSchema,
  cashSetupSchema,
  cashTransferSchema,
  daysBetween,
  discrepancyOf,
  expectedBalance,
  isSaturday,
  lunchCount,
  signedAmount,
} from './index';

describe('días de la tienda (Bogotá)', () => {
  it('una venta de las 11 p. m. en Bogotá sigue siendo de ese día aunque en UTC ya sea el siguiente', () => {
    expect(bogotaDay('2026-11-25T04:30:00.000Z')).toBe('2026-11-24'); // 11:30 p. m. Bogotá
    expect(bogotaDay('2026-11-25T05:00:00.000Z')).toBe('2026-11-25'); // 12:00 a. m. Bogotá
  });

  it('suma días y lista un rango', () => {
    expect(addDays('2026-11-30', 1)).toBe('2026-12-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(daysBetween('2026-11-28', '2026-12-01')).toEqual(['2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01']);
    expect(daysBetween('2026-11-28', '2026-11-27')).toEqual([]);
  });

  it('reconoce el sábado', () => {
    expect(isSaturday('2026-11-28')).toBe(true);
    expect(isSaturday('2026-11-27')).toBe(false);
  });
});

describe('cuadre', () => {
  it('esperado = saldo anterior + entradas - salidas, y el descuadre es contado - esperado', () => {
    const expected = expectedBalance({ openingBalance: 3_934_000, salesIn: 800_000, otherIn: 0, out: 460_000 });
    expect(expected).toBe(4_274_000);
    expect(discrepancyOf(expected, 4_254_000)).toBe(-20_000); // faltan 20.000
    expect(discrepancyOf(expected, 4_280_000)).toBe(6_000); // sobran 6.000
    expect(discrepancyOf(expected, expected)).toBe(0);
  });

  it('los gastos, comisiones, retiros, almuerzos, mecánico y devoluciones salen (negativo); el resto viene firmado', () => {
    for (const type of [
      'EXPENSE',
      'FEE',
      'WITHDRAWAL',
      'LUNCH',
      'MECHANIC_PAY',
      'REFUND',
      'BILL_PAYMENT',
      'SELLER_PAY',
      'MECHANIC_BONUS',
      'OWNER_WITHDRAWAL',
      'PART_PURCHASE',
    ] as const)
      expect(signedAmount(type, 5_000), type).toBe(-5_000);
    expect(signedAmount('DISCREPANCY', -3_000)).toBe(-3_000);
    expect(signedAmount('DISCREPANCY', 3_000)).toBe(3_000);
    expect(signedAmount('TRANSFER', 7_000)).toBe(7_000);
    // Lo que vuelve de una compra devuelta al proveedor entra a la cuenta.
    expect(signedAmount('PART_RETURN', 7_000)).toBe(7_000);
    expect(CASH_ENTRY_TYPES).toHaveLength(14);
  });

  it('el almuerzo: el del vendedor siempre y el del mecánico solo los sábados', () => {
    expect(lunchCount('2026-11-27', { seller: true, mechanic: true })).toBe(1);
    expect(lunchCount('2026-11-28', { seller: true, mechanic: true })).toBe(2);
    expect(lunchCount('2026-11-28', { seller: true, mechanic: false })).toBe(1);
    expect(lunchCount('2026-11-28', { seller: false, mechanic: false })).toBe(0);
  });
});

describe('validaciones', () => {
  it('la configuración inicial pide fecha, saldos sin repetir cuentas y valores enteros', () => {
    const ok = {
      openingDate: '2026-11-25',
      lunchAmount: 10_000,
      balances: [
        { accountId: 'a', amount: 3_934_000 },
        { accountId: 'b', amount: 629_000 },
      ],
    };
    expect(cashSetupSchema.safeParse(ok).success).toBe(true);
    expect(cashSetupSchema.safeParse({ ...ok, openingDate: '25/11/2026' }).success).toBe(false);
    expect(cashSetupSchema.safeParse({ ...ok, balances: [ok.balances[0], ok.balances[0]] }).success).toBe(false);
    expect(cashSetupSchema.safeParse({ ...ok, balances: [{ accountId: 'a', amount: -5 }] }).success).toBe(false);
    expect(cashSetupSchema.safeParse({ ...ok, balances: [] }).success).toBe(false);
  });

  it('un gasto no lleva cuenta (sale del efectivo); comisión y retiro sí; el ajuste de descuadre va firmado y con motivo', () => {
    expect(cashEntryCreateSchema.safeParse({ type: 'EXPENSE', day: '2026-11-25', amount: 8_000, note: 'bolsas de basura' }).success).toBe(true);
    expect(cashEntryCreateSchema.safeParse({ type: 'EXPENSE', day: '2026-11-25', accountId: 'a', amount: 8_000, note: 'bolsas' }).success).toBe(false);
    expect(cashEntryCreateSchema.safeParse({ type: 'FEE', day: '2026-11-25', accountId: 'ml', amount: 12_000, note: 'comisión' }).success).toBe(true);
    expect(cashEntryCreateSchema.safeParse({ type: 'FEE', day: '2026-11-25', amount: 12_000, note: 'comisión' }).success).toBe(false);
    expect(cashEntryCreateSchema.safeParse({ type: 'DISCREPANCY', day: '2026-11-25', accountId: 'a', amount: -4_000, note: 'faltaba un recibo' }).success).toBe(
      true,
    );
    expect(cashEntryCreateSchema.safeParse({ type: 'DISCREPANCY', day: '2026-11-25', accountId: 'a', amount: 0, note: 'nada' }).success).toBe(false);
    expect(cashEntryCreateSchema.safeParse({ type: 'EXPENSE', day: '2026-11-25', amount: 0, note: 'x y z' }).success).toBe(false);
    expect(cashEntryCreateSchema.safeParse({ type: 'EXPENSE', day: '2026-11-25', amount: 5_000, note: 'ab' }).success).toBe(false);
  });

  it('un traslado necesita dos cuentas distintas', () => {
    expect(cashTransferSchema.safeParse({ day: '2026-11-25', fromAccountId: 'ml', toAccountId: 'juan', amount: 600_000 }).success).toBe(true);
    expect(cashTransferSchema.safeParse({ day: '2026-11-25', fromAccountId: 'ml', toAccountId: 'ml', amount: 600_000 }).success).toBe(false);
    expect(cashTransferSchema.safeParse({ day: '2026-11-25', fromAccountId: 'ml', toAccountId: 'juan', amount: 0 }).success).toBe(false);
  });

  it('cerrar el día pide lo contado por cuenta (sin repetir), el almuerzo y las devoluciones', () => {
    const ok = { counted: [{ accountId: 'a', amount: 4_274_000 }], lunchSeller: true, lunchMechanic: false };
    expect(cashCloseSchema.parse(ok).refunds).toEqual([]);
    expect(cashCloseSchema.safeParse({ ...ok, counted: [] }).success).toBe(false);
    expect(cashCloseSchema.safeParse({ ...ok, counted: [ok.counted[0], ok.counted[0]] }).success).toBe(false);
    expect(cashCloseSchema.safeParse({ ...ok, lunchSeller: 'si' }).success).toBe(false);
    expect(cashCloseSchema.safeParse({ ...ok, extra: 1 }).success).toBe(false);
  });
});
