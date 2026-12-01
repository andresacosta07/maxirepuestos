import { describe, expect, it } from 'vitest';
import { collectedByAccount, paidByAccount, salesCollectedQuerySchema, type CollectedPayment } from './collected';

const pay = (accountId: string, amount: number, extra: Partial<CollectedPayment> = {}): CollectedPayment => ({
  accountId,
  accountName: accountId.toUpperCase(),
  accountKind: accountId === 'efectivo' ? 'CASH' : 'DIGITAL',
  sortOrder: { efectivo: 0, juan: 1, nequi: 2, ml: 4 }[accountId] ?? 9,
  amount,
  fee: 0,
  saleDay: '2026-12-01',
  saleVoided: false,
  ...extra,
});

describe('lo cobrado por cuenta (para comparar con el cierre de caja)', () => {
  it('suma por cuenta en el orden de las cuentas; Mercado Libre entra neto', () => {
    const result = collectedByAccount(
      [pay('nequi', 22_000), pay('efectivo', 100_000), pay('efectivo', 131_000), pay('ml', 200_000, { fee: 28_000 })],
      '2026-12-01',
      '2026-12-01',
      { total: 453_000, count: 4 },
    );
    expect(result.accounts.map((a) => [a.name, a.payments, a.amount, a.fee, a.net])).toEqual([
      ['EFECTIVO', 2, 231_000, 0, 231_000],
      ['NEQUI', 1, 22_000, 0, 22_000],
      ['ML', 1, 200_000, 28_000, 172_000],
    ]);
    expect(result.total).toEqual({ payments: 4, amount: 453_000, fee: 28_000, net: 425_000 });
  });

  it('el cuadre: vendido − crédito + abonos de antes + pagado en anuladas − comisión = entró a las cuentas', () => {
    // Hoy se vendieron 3 ventas por 500.000 (una de 200.000 por Mercado Libre, con 28.000 de comisión) y una de 100.000 quedó
    // a crédito con un abono de 40.000. Además: un abono de 50.000 a una venta del 28 y una venta de 30.000 pagada y anulada.
    const result = collectedByAccount(
      [
        pay('efectivo', 200_000),
        pay('ml', 200_000, { fee: 28_000 }),
        pay('nequi', 40_000),
        pay('efectivo', 50_000, { saleDay: '2026-11-28' }),
        pay('efectivo', 30_000, { saleVoided: true }),
      ],
      '2026-12-01',
      '2026-12-01',
      { total: 500_000, count: 3 },
    );
    const r = result.reconciliation;
    expect(r).toEqual({ sold: 500_000, salesCount: 3, credit: 60_000, earlier: 50_000, earlierPayments: 1, voided: 30_000, fees: 28_000, net: 492_000 });
    expect(r.sold - r.credit + r.earlier + r.voided - r.fees).toBe(r.net);
    expect(result.total.net).toBe(r.net);
  });

  it('sin pagos todo queda en cero', () => {
    expect(collectedByAccount([], '2026-12-01', '2026-12-01', { total: 0, count: 0 })).toMatchObject({ accounts: [], total: { payments: 0, net: 0 } });
  });

  it('cómo se pagó una venta: total por cuenta', () => {
    const efectivo = { id: 'e', name: 'Efectivo' };
    const nequi = { id: 'n', name: 'Nequi Andres' };
    expect(
      paidByAccount([
        { amount: 100_000, account: efectivo },
        { amount: 22_000, account: nequi },
        { amount: 5_000, account: efectivo },
      ]),
    ).toEqual([
      { accountId: 'e', account: 'Efectivo', amount: 105_000 },
      { accountId: 'n', account: 'Nequi Andres', amount: 22_000 },
    ]);
  });

  it('el período va en orden y hasta un año', () => {
    expect(salesCollectedQuerySchema.safeParse({ from: '2026-12-01', to: '2026-12-01' }).success).toBe(true);
    expect(salesCollectedQuerySchema.safeParse({ from: '2026-12-02', to: '2026-12-01' }).success).toBe(false);
    expect(salesCollectedQuerySchema.safeParse({ from: '2025-01-01', to: '2026-12-01' }).success).toBe(false);
  });
});
