import { describe, expect, it } from 'vitest';
import {
  autoOutByAccount,
  buildCountRows,
  countRow,
  dayBalance,
  defaultTransfersRange,
  entryFundsProblem,
  groupTransfersByDay,
  expectedFor,
  followingDay,
  formatDay,
  previousDay,
} from './cashMath';
import type { DayAccount, DayView } from './cashQueries';

const account = (id: string, kind: 'CASH' | 'DIGITAL', over: Partial<DayAccount> = {}): DayAccount => ({
  id,
  name: id,
  kind,
  isActive: true,
  openingBalance: 0,
  salesIn: 0,
  manualIn: 0,
  manualOut: 0,
  snapshot: null,
  ...over,
});

const day = (over: Partial<DayView> = {}): DayView => ({
  day: '2026-11-27', // Friday
  status: 'OPEN',
  isSaturday: false,
  lunchAmount: 10_000,
  canClose: true,
  blockedReason: null,
  canReopen: false,
  reopenBlockedByMonth: null,
  accounts: [account('cash', 'CASH', { openingBalance: 3_934_000, salesIn: 273_000, manualOut: 8_000 }), account('nequi', 'DIGITAL', { salesIn: 500_000 })],
  entries: [],
  sales: { count: 2, total: 773_000, labor: 500_000, mechanic: 250_000, creditCount: 0, creditPending: 0 },
  marketplaceFees: 0,
  mechanics: [{ mechanicId: 'm1', name: 'Carlos', amount: 250_000, salesCount: 1 }],
  refunds: [],
  receivable: { count: 0, balance: 0 },
  closed: null,
  ...over,
});

describe('lo que hará el cierre (antes de hacerlo)', () => {
  it('el mecánico y el almuerzo salen del efectivo', () => {
    const out = autoOutByAccount(day(), { lunchSeller: true, lunchMechanic: false, refundAccounts: {} });
    expect(out.get('cash')).toBe(250_000 + 10_000);
    expect(out.get('nequi')).toBeUndefined();
  });

  it('el almuerzo del mecánico solo cuenta los sábados', () => {
    const friday = autoOutByAccount(day(), { lunchSeller: true, lunchMechanic: true, refundAccounts: {} });
    expect(friday.get('cash')).toBe(260_000);
    const saturday = autoOutByAccount(day({ day: '2026-11-28', isSaturday: true }), { lunchSeller: true, lunchMechanic: true, refundAccounts: {} });
    expect(saturday.get('cash')).toBe(250_000 + 20_000);
  });

  it('cada devolución sale de la cuenta elegida (por defecto el efectivo)', () => {
    const withRefunds = day({
      refunds: [
        { saleId: 's1', code: 'VEN-000001', customerName: null, amount: 100_000 },
        { saleId: 's2', code: 'VEN-000002', customerName: null, amount: 40_000 },
      ],
    });
    const out = autoOutByAccount(withRefunds, { lunchSeller: false, lunchMechanic: false, refundAccounts: { s1: 'nequi' } });
    expect(out.get('nequi')).toBe(100_000);
    expect(out.get('cash')).toBe(250_000 + 40_000);
  });
});

describe('esperado, contado y diferencia', () => {
  it('esperado = saldo anterior + cobrado + entradas − salidas manuales − salidas del cierre', () => {
    const d = day();
    const out = autoOutByAccount(d, { lunchSeller: true, lunchMechanic: false, refundAccounts: {} });
    expect(expectedFor(d.accounts[0] as DayAccount, out)).toBe(3_934_000 + 273_000 - 8_000 - 260_000);
    expect(expectedFor(d.accounts[1] as DayAccount, out)).toBe(500_000);
  });

  it('un día cerrado muestra lo guardado', () => {
    const closed = account('cash', 'CASH', { snapshot: { otherIn: 0, out: 1, expected: 777, counted: 770, difference: -7 } });
    expect(expectedFor(closed, new Map())).toBe(777);
  });

  it('mientras no se escribe nada, lo contado es lo esperado (sin diferencia); al escribir se ve el faltante o sobrante', () => {
    expect(countRow(4_000_000, undefined)).toEqual({ counted: 4_000_000, difference: 0 });
    expect(countRow(4_000_000, '')).toEqual({ counted: 4_000_000, difference: 0 });
    expect(countRow(4_000_000, '3995000')).toEqual({ counted: 3_995_000, difference: -5_000 });
    expect(countRow(4_000_000, '4002000')).toEqual({ counted: 4_002_000, difference: 2_000 });
  });
});

describe('días', () => {
  it('no se sale del rango de los libros', () => {
    expect(previousDay('2026-11-25', '2026-11-25')).toBe('2026-11-25');
    expect(previousDay('2026-11-26', '2026-11-25')).toBe('2026-11-25');
    expect(followingDay('2026-11-26', '2026-11-26')).toBe('2026-11-26');
    expect(followingDay('2026-11-25', '2026-11-26')).toBe('2026-11-26');
  });

  it('el día se muestra en español sin correrse por la zona horaria', () => {
    expect(formatDay('2026-11-24')).toBe('martes, 24 de noviembre de 2026');
  });
});

describe('filas del cuadre', () => {
  it('día abierto: esperado con las salidas del cierre, y la diferencia solo donde se escribió algo', () => {
    const d = day();
    const out = autoOutByAccount(d, { lunchSeller: true, lunchMechanic: false, refundAccounts: {} });
    const rows = buildCountRows(d, out, { cash: '4000000' });
    const cash = rows[0];
    expect(cash).toMatchObject({
      openingBalance: 3_934_000,
      salesIn: 273_000,
      entriesIn: 0,
      out: 268_000,
      expected: 3_939_000,
      counted: 4_000_000,
      difference: 61_000,
    });
    expect(rows[1]).toMatchObject({ expected: 500_000, counted: 500_000, difference: 0 });
    expect(rows.reduce((sum, r) => sum + r.counted, 0)).toBe(4_500_000); // total activo
  });

  it('día cerrado: muestra lo guardado aunque cambien los datos de hoy', () => {
    const closed = day({
      status: 'CLOSED',
      accounts: [account('cash', 'CASH', { openingBalance: 10, salesIn: 5, snapshot: { otherIn: 2, out: 3, expected: 14, counted: 12, difference: -2 } })],
    });
    expect(buildCountRows(closed, new Map(), { cash: '999' })[0]).toMatchObject({ entriesIn: 2, out: 3, expected: 14, counted: 12, difference: -2 });
  });
});

describe('sin saldo no sale plata (aviso antes de guardar)', () => {
  // Efectivo: 3.934.000 + 273.000 − 8.000 = 4.199.000. Nequi: 500.000.
  const accounts = day().accounts;
  const form = (accountId: string, amount: number, subtracts = false) => ({ accountId, amount, subtracts });

  it('lo que tiene cada cuenta ahora', () => {
    expect(accounts.map(dayBalance)).toEqual([4_199_000, 500_000]);
  });

  it('el gasto mira el efectivo; la comisión, el retiro y el traslado, la cuenta elegida', () => {
    expect(entryFundsProblem('EXPENSE', accounts, form('', 4_199_000))).toBeNull();
    expect(entryFundsProblem('EXPENSE', accounts, form('', 4_199_001))).toMatch(/^cash no tiene saldo suficiente/);
    expect(entryFundsProblem('FEE', accounts, form('nequi', 500_001))).toMatch(/^nequi no tiene saldo suficiente/);
    expect(entryFundsProblem('WITHDRAWAL', accounts, form('nequi', 500_000))).toBeNull();
    expect(entryFundsProblem('TRANSFER', accounts, form('nequi', 600_000))).toMatch(/^nequi/);
  });

  it('un ajuste que suma no saca plata; uno que resta, sí', () => {
    expect(entryFundsProblem('DISCREPANCY', accounts, form('nequi', 900_000))).toBeNull();
    expect(entryFundsProblem('DISCREPANCY', accounts, form('nequi', 900_000, true))).toMatch(/^nequi/);
  });

  it('sin valor o sin cuenta elegida todavía no avisa nada', () => {
    expect(entryFundsProblem('FEE', accounts, form('nequi', 0))).toBeNull();
    expect(entryFundsProblem('FEE', accounts, form('', 9_000_000))).toBeNull();
  });
});

describe('registro de traslados', () => {
  it('empieza en el mes actual, sin ir antes del inicio de los libros', () => {
    expect(defaultTransfersRange('2026-12-15', '2026-12-01')).toEqual({ from: '2026-12-01', to: '2026-12-15' });
    expect(defaultTransfersRange('2027-01-03', '2026-12-01')).toEqual({ from: '2027-01-01', to: '2027-01-03' });
    expect(defaultTransfersRange('2026-12-15', '2026-12-10')).toEqual({ from: '2026-12-10', to: '2026-12-15' });
  });

  it('agrupa por día en el orden en que llegan', () => {
    const t = (groupId: string, day: string) => ({
      groupId,
      day,
      from: { id: 'e', name: 'Efectivo' },
      to: { id: 'n', name: 'Nequi' },
      amount: 1,
      note: null,
      createdBy: 'Andres',
      createdAt: `${day}T15:00:00.000Z`,
      voided: null,
    });
    const groups = groupTransfersByDay([t('c', '2026-12-03'), t('b', '2026-12-03'), t('a', '2026-12-01')]);
    expect(groups.map((g) => [g.day, g.items.map((i) => i.groupId)])).toEqual([
      ['2026-12-03', ['c', 'b']],
      ['2026-12-01', ['a']],
    ]);
  });
});
