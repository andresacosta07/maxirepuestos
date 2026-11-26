import { describe, expect, it } from 'vitest';
import { closingEntries, closingOutByAccount, type ClosingInput } from './closing';

const base: ClosingInput = {
  day: '2026-11-27', // viernes
  cashAccountId: 'cash',
  lunchAmount: 10_000,
  lunchSeller: true,
  lunchMechanic: true,
  mechanics: [{ mechanicId: 'm1', name: 'CARLOS', amount: 250_000, salesCount: 1 }],
  refunds: [{ saleId: 's1', code: 'VEN-000001', amount: 100_000, accountId: 'nequi' }],
};

describe('movimientos del cierre del día (fórmula única, M-12)', () => {
  it('pago al mecánico y almuerzo del efectivo; la devolución de la cuenta elegida', () => {
    expect(closingEntries(base)).toEqual([
      { type: 'MECHANIC_PAY', accountId: 'cash', amount: -250_000, mechanicId: 'm1', note: 'Pago a CARLOS (1 venta con mano de obra)' },
      { type: 'LUNCH', accountId: 'cash', amount: -10_000, note: 'Almuerzo del vendedor' },
      { type: 'REFUND', accountId: 'nequi', amount: -100_000, saleId: 's1', note: 'Devolución al cliente de VEN-000001' },
    ]);
  });

  it('el almuerzo del mecánico solo sale los sábados', () => {
    const saturday = closingEntries({ ...base, day: '2026-11-28', refunds: [] });
    expect(saturday.filter((e) => e.type === 'LUNCH').map((e) => e.note)).toEqual(['Almuerzo del vendedor', 'Almuerzo del mecánico (sábado)']);
  });

  it('sin valor de almuerzo no hay movimiento de almuerzo', () => {
    expect(closingEntries({ ...base, lunchAmount: 0 }).some((e) => e.type === 'LUNCH')).toBe(false);
  });

  it('lo que sale de cada cuenta', () => {
    const out = closingOutByAccount(
      closingEntries({ ...base, mechanics: [...base.mechanics, { mechanicId: 'm2', name: 'LUIS', amount: 30_000, salesCount: 2 }] }),
    );
    expect(out.get('cash')).toBe(250_000 + 30_000 + 10_000);
    expect(out.get('nequi')).toBe(100_000);
    expect(closingOutByAccount([]).size).toBe(0);
  });
});
