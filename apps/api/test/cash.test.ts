import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { addDays, bogotaDay, isSaturday } from '@maxi/shared';
import { createProduct, move } from './helpers/factories';
import { startTestApp, type TestApp } from './helpers/test-app';

interface AccountRow {
  id: string;
  name: string;
  kind: string;
  openingBalance: number;
  salesIn: number;
  manualIn: number;
  manualOut: number;
  snapshot: { otherIn: number; out: number; expected: number; counted: number; difference: number } | null;
}

interface DayView {
  day: string;
  status: 'OPEN' | 'CLOSED';
  canClose: boolean;
  blockedReason: string | null;
  canReopen: boolean;
  lunchAmount: number;
  accounts: AccountRow[];
  entries: Array<{ id: string; type: string; accountName: string; amount: number; note: string | null; source: string; groupId: string | null }>;
  sales: { count: number; total: number; labor: number; mechanic: number; creditCount: number; creditPending: number };
  mechanics: Array<{ name: string; amount: number; salesCount: number }>;
  refunds: Array<{ saleId: string; code: string; amount: number }>;
  closed: { totalAsset: number; discrepancy: number } | null;
}

interface Overview {
  configured: boolean;
  totalAsset: number;
  discrepancyTotal: number;
  nextDay: string;
  pendingDays: number;
  lastClosedDay: string | null;
  accounts: Array<{ id: string; name: string; balance: number; discrepancy: number }>;
  recentDiscrepancies: Array<{ amount: number; day: string }>;
}

const TODAY = bogotaDay(new Date());
const D0 = addDays(TODAY, -2);
const D1 = addDays(TODAY, -1);

describe('cierre de caja', () => {
  let app: TestApp;
  const id: Record<string, string> = {};

  before(async () => {
    app = await startTestApp();
    for (const name of ['Efectivo', 'Cuenta Juan', 'Nequi Andres', 'Nequi Arturo', 'Mercado Libre']) {
      id[name] = (await app.prisma.paymentAccount.findFirstOrThrow({ where: { name } })).id;
    }
    await app.request('POST', '/sales-config/mechanics', { name: 'Carlos' });
  });
  after(async () => {
    await app.close();
  });

  const view = async (day: string) => (await app.request<DayView>('GET', `/cash/days/${day}`)).body;
  const overview = async () => (await app.request<Overview>('GET', '/cash')).body;
  /** What the books expect in each account (before the automatic movements), plus an adjustment per account name. */
  const counted = (v: DayView, extraOut: Record<string, number> = {}, adjust: Record<string, number> = {}) =>
    v.accounts.map((a) => ({
      accountId: a.id,
      amount: a.openingBalance + a.salesIn + a.manualIn - a.manualOut - (extraOut[a.name] ?? 0) + (adjust[a.name] ?? 0),
    }));
  const close = (day: string, body: Record<string, unknown>) => app.request<DayView>('POST', `/cash/days/${day}/close`, body);
  const quiet = { lunchSeller: false, lunchMechanic: false, refunds: [] };

  describe('permisos y antes de empezar', () => {
    it('solo el administrador entra al cierre', async () => {
      for (const [method, path] of [
        ['GET', '/cash'],
        ['GET', '/cash/closes'],
        ['GET', `/cash/days/${TODAY}`],
        ['POST', '/cash/setup'],
        ['POST', '/cash/entries'],
      ] as const) {
        assert.equal((await app.vendedor.request(method, path, method === 'POST' ? {} : undefined)).status, 403, path);
        assert.equal((await app.newClient().request(method, path, method === 'POST' ? {} : undefined)).status, 401, path);
      }
    });

    it('sin saldos iniciales no se puede cerrar ni registrar movimientos', async () => {
      assert.equal((await overview()).configured, false);
      const day = await view(TODAY);
      assert.equal(day.canClose, false);
      assert.match(day.blockedReason ?? '', /saldos iniciales/);
      assert.equal((await app.request('POST', '/cash/entries', { type: 'EXPENSE', day: TODAY, amount: 5000, note: 'bolsas' })).status, 422);
      assert.equal((await close(TODAY, { ...quiet, counted: [{ accountId: id['Efectivo'], amount: 0 }] })).status, 422);
    });

    it('valida los saldos iniciales: fecha no futura, cuentas que existan, sin negativos', async () => {
      const base = { openingDate: D0, lunchAmount: 10000, balances: [{ accountId: id['Efectivo'], amount: 3934000 }] };
      assert.equal((await app.request('POST', '/cash/setup', { ...base, openingDate: addDays(TODAY, 1) })).status, 422);
      assert.equal((await app.request('POST', '/cash/setup', { ...base, balances: [{ accountId: 'no-existe', amount: 1 }] })).status, 422);
      assert.equal((await app.request('POST', '/cash/setup', { ...base, balances: [{ accountId: id['Efectivo'], amount: -1 }] })).status, 400);
    });

    it('los saldos iniciales de la imagen del dueño dan un total activo de 6.766.000', async () => {
      const res = await app.request<Overview>('POST', '/cash/setup', {
        openingDate: D0,
        lunchAmount: 10000,
        balances: [
          { accountId: id['Efectivo'], amount: 3934000 },
          { accountId: id['Mercado Libre'], amount: 629000 },
          { accountId: id['Cuenta Juan'], amount: 2203000 },
        ],
      });
      assert.equal(res.status, 201, JSON.stringify(res.body));
      const now = await overview();
      assert.deepEqual(
        { configured: now.configured, total: now.totalAsset, next: now.nextDay, pending: now.pendingDays, disc: now.discrepancyTotal },
        { configured: true, total: 6766000, next: D0, pending: 3, disc: 0 },
      );
    });
  });

  describe('días en orden y descuadre acumulado', () => {
    it('los días se cierran en orden', async () => {
      const wrong = await close(D1, { ...quiet, counted: counted(await view(D1)) });
      assert.equal(wrong.status, 422);
      assert.match(JSON.stringify(wrong.body), new RegExp(`Cierra primero el día ${D0}`));
    });

    it('un día sin movimientos cierra con lo contado igual a lo esperado, y exige contar todas las cuentas', async () => {
      const v = await view(D0);
      assert.equal(v.canClose, true);
      const partial = v.accounts.slice(1).map((a) => ({ accountId: a.id, amount: a.openingBalance }));
      assert.equal((await close(D0, { ...quiet, counted: partial })).status, 422, 'falta contar una cuenta');
    });

    it('un faltante de 5.000 en efectivo queda como descuadre y el efectivo del libro pasa a ser lo contado', async () => {
      const v = await view(D0);
      const res = await close(D0, { ...quiet, counted: counted(v, {}, { Efectivo: -5000 }) });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.equal(res.body.status, 'CLOSED');
      assert.deepEqual({ discrepancy: res.body.closed?.discrepancy, total: res.body.closed?.totalAsset }, { discrepancy: -5000, total: 6766000 - 5000 });
      const cash = res.body.accounts.find((a) => a.name === 'Efectivo');
      assert.deepEqual(
        { expected: cash?.snapshot?.expected, counted: cash?.snapshot?.counted, diff: cash?.snapshot?.difference },
        { expected: 3934000, counted: 3929000, diff: -5000 },
      );

      const next = await view(D1);
      assert.equal(next.accounts.find((a) => a.name === 'Efectivo')?.openingBalance, 3929000, 'el día siguiente parte de lo contado');
      assert.equal((await overview()).discrepancyTotal, -5000);
    });

    it('un sobrante de 2.000 al día siguiente se suma al acumulado (−3.000) y el activo coincide con lo contado', async () => {
      const v = await view(D1);
      const res = await close(D1, { ...quiet, counted: counted(v, {}, { 'Cuenta Juan': 2000 }) });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      const now = await overview();
      assert.deepEqual(
        { disc: now.discrepancyTotal, total: now.totalAsset, last: now.lastClosedDay, next: now.nextDay },
        { disc: -3000, total: 6766000 - 3000, last: D1, next: TODAY },
      );
      assert.deepEqual(
        now.recentDiscrepancies.map((d) => d.amount).sort((a, b) => a - b),
        [-5000, 2000],
      );
      assert.equal(now.accounts.find((a) => a.name === 'Cuenta Juan')?.discrepancy, 2000);
    });

    it('un día cerrado no recibe movimientos ni se anulan los suyos', async () => {
      assert.equal((await close(D1, { ...quiet, counted: counted(await view(D1)) })).status, 422, 'ya está cerrado');
      assert.equal((await app.request('POST', '/cash/entries', { type: 'EXPENSE', day: D1, amount: 5000, note: 'bolsas' })).status, 422);
      const closedEntry = (await view(D1)).entries[0];
      assert.equal((await app.request('POST', `/cash/entries/${closedEntry?.id}/void`, { reason: 'intento' })).status, 422);
    });
  });

  describe('el día con ventas', () => {
    let laborSale: { id: string; code: string };
    let cashSale: { id: string; code: string };

    before(async () => {
      const product = await createProduct(app, { costGross: 100000 });
      await move(app, product.id, 'IN', 10);
      const sell = (body: Record<string, unknown>) => app.vendedor.request<{ id: string; code: string }>('POST', '/sales', body);
      const customer = { customerName: 'juan pérez', customerPhone: '3001234567', vehiclePlate: 'ABC123', vehicleModel: 'spark' };
      // 500.000 of labor paid with Nequi (250.000 for the mechanic), a part paid in cash, and a credit sale paid 100.000 in cash.
      const a = await sell({
        lines: [{ type: 'LABOR', description: 'alineación', unitPrice: 500000 }],
        payments: [{ accountId: id['Nequi Andres'], amount: 500000 }],
        ...customer,
      });
      const b = await sell({
        lines: [{ type: 'PRODUCT', productId: product.id, quantity: 1, unitPrice: 173000 }],
        payments: [{ accountId: id['Efectivo'], amount: 173000 }],
      });
      const c = await sell({
        lines: [{ type: 'USED_PART', description: 'rótula usada', quantity: 1, unitPrice: 300000 }],
        payments: [{ accountId: id['Efectivo'], amount: 100000 }],
        customerName: 'ana',
        customerPhone: '3109876543',
      });
      assert.deepEqual([a.status, b.status, c.status], [201, 201, 201]);
      laborSale = a.body;
      cashSale = b.body;
    });

    it('resume las ventas, lo cobrado por cuenta, lo que se le paga al mecánico y lo que queda por cobrar', async () => {
      const v = await view(TODAY);
      assert.equal(v.canClose, true);
      // The credit sale: 300.000 sold, 100.000 paid → 200.000 still owed of today's sales; the mechanic's half of the labor apart.
      assert.deepEqual(v.sales, { count: 3, total: 973000, labor: 500000, mechanic: 250000, creditCount: 1, creditPending: 200000 });
      assert.deepEqual(
        v.mechanics.map((m) => [m.name, m.amount, m.salesCount]),
        [['Carlos', 250000, 1]],
      );
      const byName = (name: string) => v.accounts.find((a) => a.name === name);
      assert.equal(byName('Efectivo')?.salesIn, 273000);
      assert.equal(byName('Nequi Andres')?.salesIn, 500000);
      assert.deepEqual(await app.request('GET', `/cash/days/${TODAY}`).then((r) => (r.body as { receivable: unknown }).receivable), {
        count: 1,
        balance: 200000,
      });
    });

    it('el gasto sale siempre del efectivo; la comisión y el retiro, de la cuenta elegida; los traslados mueven plata entre cuentas', async () => {
      const expense = await app.request<DayView>('POST', '/cash/entries', { type: 'EXPENSE', day: TODAY, amount: 8000, note: 'bolsas de basura' });
      assert.equal(expense.status, 201, JSON.stringify(expense.body));
      assert.deepEqual(
        expense.body.entries.map((e) => [e.type, e.accountName, e.amount]),
        [['EXPENSE', 'Efectivo', -8000]],
      );
      assert.equal(
        (await app.request('POST', '/cash/entries', { type: 'EXPENSE', day: TODAY, accountId: id['Nequi Andres'], amount: 8000, note: 'bolsas' })).status,
        400,
        'un gasto no elige cuenta',
      );

      assert.equal(
        (await app.request('POST', '/cash/entries', { type: 'FEE', day: TODAY, accountId: id['Mercado Libre'], amount: 12000, note: 'comisión Mercado Libre' }))
          .status,
        201,
      );
      const transfer = await app.request<DayView>('POST', '/cash/transfers', {
        day: TODAY,
        fromAccountId: id['Mercado Libre'],
        toAccountId: id['Cuenta Juan'],
        amount: 100000,
      });
      assert.equal(transfer.status, 201, JSON.stringify(transfer.body));
      const legs = transfer.body.entries.filter((e) => e.type === 'TRANSFER');
      assert.deepEqual(
        legs.map((e) => e.amount).sort((x, y) => x - y),
        [-100000, 100000],
      );
      assert.equal(legs[0]?.groupId, legs[1]?.groupId);

      const ml = transfer.body.accounts.find((a) => a.name === 'Mercado Libre');
      const juan = transfer.body.accounts.find((a) => a.name === 'Cuenta Juan');
      assert.deepEqual([ml?.manualOut, juan?.manualIn], [112000, 100000]);
      assert.equal(
        (await app.request('POST', '/cash/transfers', { day: TODAY, fromAccountId: id['Efectivo'], toAccountId: id['Efectivo'], amount: 1000 })).status,
        400,
      );
    });

    it('anular un movimiento anula los dos lados del traslado y deja de contar', async () => {
      const v = await view(TODAY);
      const leg = v.entries.find((e) => e.type === 'TRANSFER');
      const res = await app.request<DayView>('POST', `/cash/entries/${leg?.id}/void`, { reason: 'me equivoqué de cuenta' });
      assert.equal(res.status, 200);
      assert.equal(res.body.entries.filter((e) => e.type === 'TRANSFER').length, 0);
      assert.equal((await app.request('POST', `/cash/entries/${leg?.id}/void`, { reason: 'otra vez' })).status, 422);
      // Do the transfer again for the rest of the test.
      await app.request('POST', '/cash/transfers', { day: TODAY, fromAccountId: id['Mercado Libre'], toAccountId: id['Cuenta Juan'], amount: 100000 });
    });

    it('una venta anulada antes del cierre sale de lo del mecánico y obliga a elegir de qué cuenta se devuelve', async () => {
      const voided = await app.request('POST', `/sales/${laborSale.id}/void`, { reason: 'el cliente se arrepintió' });
      assert.equal(voided.status, 200);
      const v = await view(TODAY);
      assert.deepEqual(v.mechanics, [], 'ya no se le paga por esa venta');
      assert.deepEqual(
        v.refunds.map((r) => [r.code, r.amount]),
        [[laborSale.code, 500000]],
      );
      assert.equal((await close(TODAY, { ...quiet, counted: counted(v) })).status, 422, 'falta elegir la cuenta de la devolución');
    });

    it('cierra el día: pago al mecánico, almuerzo, devolución, descuadre y snapshot', async () => {
      // A second labor sale so the mechanic has something to be paid, then close.
      const labor = await app.vendedor.request<{ id: string }>('POST', '/sales', {
        lines: [{ type: 'LABOR', description: 'montaje', unitPrice: 100000 }],
        payments: [{ accountId: id['Efectivo'], amount: 100000 }],
        customerName: 'luis',
        customerPhone: '3201112233',
        vehiclePlate: 'XYZ987',
        vehicleModel: 'logan',
      });
      assert.equal(labor.status, 201);

      const v = await view(TODAY);
      assert.deepEqual(
        v.mechanics.map((m) => m.amount),
        [50000],
      );
      const saturday = isSaturday(TODAY);
      const lunches = saturday ? 2 : 1;
      const cashOut = 50000 + 10000 * lunches + 0; // mechanic + lunches (the refund comes out of Nequi Andres)
      const body = {
        lunchSeller: true,
        lunchMechanic: saturday,
        refunds: [{ saleId: laborSale.id, accountId: id['Nequi Andres'] }],
        counted: counted(v, { Efectivo: cashOut, 'Nequi Andres': 500000 }, { Efectivo: -3000 }),
      };
      const res = await close(TODAY, body);
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.equal(res.body.status, 'CLOSED');

      const types = res.body.entries.map((e) => e.type).sort();
      assert.deepEqual(types.filter((t) => t === 'LUNCH').length, lunches);
      assert.ok(types.includes('MECHANIC_PAY') && types.includes('REFUND') && types.includes('DISCREPANCY') && types.includes('EXPENSE'));
      assert.ok(res.body.entries.filter((e) => e.source === 'CLOSE').every((e) => e.amount !== 0));
      const cash = res.body.accounts.find((a) => a.name === 'Efectivo');
      assert.equal(cash?.snapshot?.difference, -3000);
      assert.equal(res.body.closed?.discrepancy, -3000);

      const now = await overview();
      assert.equal(now.discrepancyTotal, -3000 - 3000, 'el acumulado suma los tres días: −5.000, +2.000 y −3.000');
      assert.equal(now.totalAsset, res.body.closed?.totalAsset, 'el activo del libro es lo contado');
      assert.equal(now.nextDay, addDays(TODAY, 1));
      assert.equal(now.pendingDays, 0);
      assert.equal((await app.request<unknown[]>('GET', '/cash/closes')).body.length, 3);
    });

    it('el almuerzo del mecánico solo se acepta los sábados', async () => {
      // Reopen and try to close with the wrong flag on a non-Saturday (skipped on Saturdays, where it is valid).
      if (isSaturday(TODAY)) return;
      assert.equal((await app.request('POST', `/cash/days/${TODAY}/reopen`, { reason: 'probar el almuerzo' })).status, 200);
      const v = await view(TODAY);
      assert.equal((await close(TODAY, { lunchSeller: true, lunchMechanic: true, refunds: [], counted: counted(v) })).status, 422);
      // Back to closed for the next tests.
      const again = await view(TODAY);
      const res = await close(TODAY, {
        lunchSeller: true,
        lunchMechanic: false,
        refunds: [{ saleId: laborSale.id, accountId: id['Nequi Andres'] }],
        counted: counted(again, { Efectivo: 60000, 'Nequi Andres': 500000 }, { Efectivo: -3000 }),
      });
      assert.equal(res.status, 200, JSON.stringify(res.body));
    });

    it('reabrir: solo el último día cerrado, con motivo; deshace lo que hizo el cierre y se puede volver a cerrar igual', async () => {
      assert.equal((await app.request('POST', `/cash/days/${D1}/reopen`, { reason: 'corregir' })).status, 422, 'primero hay que reabrir el último');
      assert.equal((await app.request('POST', `/cash/days/${TODAY}/reopen`, {})).status, 400, 'pide motivo');
      assert.equal((await app.vendedor.request('POST', `/cash/days/${TODAY}/reopen`, { reason: 'intento' })).status, 403);

      const closedView = await view(TODAY);
      assert.equal(closedView.canReopen, true);
      const totalBefore = closedView.closed?.totalAsset;

      const reopened = await app.request<DayView>('POST', `/cash/days/${TODAY}/reopen`, { reason: 'faltaba registrar un gasto' });
      assert.equal(reopened.status, 200, JSON.stringify(reopened.body));
      assert.equal(reopened.body.status, 'OPEN');
      assert.deepEqual(
        reopened.body.entries.filter((e) => e.source === 'CLOSE'),
        [],
        'lo del cierre se deshizo',
      );
      assert.ok(
        reopened.body.entries.some((e) => e.type === 'EXPENSE'),
        'lo que escribió el administrador se conserva',
      );
      assert.equal((await overview()).discrepancyTotal, -3000, 'el descuadre de hoy se deshizo: quedan −5.000 y +2.000');
      assert.equal((await app.prisma.cashDay.findUniqueOrThrow({ where: { day: TODAY } })).reopenCount >= 1, true);
      const log = await app.prisma.auditLog.findFirst({ where: { entity: 'CashDay', entityId: TODAY, action: 'REOPEN' }, orderBy: { createdAt: 'desc' } });
      assert.match(log?.changes ?? '', /faltaba registrar un gasto/);

      // The mistake can now be fixed (a new expense) and the day closed again.
      await app.request('POST', '/cash/entries', { type: 'EXPENSE', day: TODAY, amount: 4000, note: 'aseo' });
      const v = await view(TODAY);
      const res = await close(TODAY, {
        lunchSeller: true,
        lunchMechanic: isSaturday(TODAY),
        refunds: [{ saleId: laborSale.id, accountId: id['Nequi Andres'] }],
        counted: counted(v, { Efectivo: 50000 + 10000 * (isSaturday(TODAY) ? 2 : 1), 'Nequi Andres': 500000 }),
      });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.equal(res.body.closed?.discrepancy, 0);
      assert.equal(res.body.closed?.totalAsset, (totalBefore ?? 0) + 3000 - 4000, 'sin el faltante de 3.000 y con 4.000 más de gasto');
      assert.ok(cashSale.id);
    });
  });

  describe('reglas de la base de datos', () => {
    it('los movimientos de caja no se editan ni se borran, solo se anulan', async () => {
      const entry = await app.prisma.cashEntry.findFirstOrThrow();
      await assert.rejects(() => app.prisma.cashEntry.update({ where: { id: entry.id }, data: { amount: 1 } }));
      await assert.rejects(() => app.prisma.cashEntry.delete({ where: { id: entry.id } }));
    });

    it('en la base, un movimiento de caja solo se anula UNA vez: ninguna otra columna cambia y no se «des-anula» (M-5)', async () => {
      const entry = await app.prisma.cashEntry.create({
        data: {
          day: TODAY,
          type: 'EXPENSE',
          accountId: id['Efectivo'] as string,
          amount: -1000,
          source: 'MANUAL',
          note: 'prueba',
          createdById: app.ids.adminId,
        },
      });
      // Prisma reports a trigger abort as P2003 (see CLAUDE.md); none of these changes touches a real relation.
      const TRIGGER_ABORT = { code: 'P2003' };
      const change = (data: Record<string, unknown>) => app.prisma.cashEntry.update({ where: { id: entry.id }, data });
      for (const data of [
        { note: 'otra nota' },
        { source: 'CLOSE' },
        { groupId: 'otro-grupo' },
        { saleId: null, payableId: 'otra-factura' },
        { createdById: app.ids.vendedorId },
        { voidReason: 'sin anular' }, // the reason alone, without voiding
      ]) {
        await assert.rejects(() => change(data), TRIGGER_ABORT, JSON.stringify(data));
      }

      await change({ voidedAt: new Date(), voidedById: app.ids.adminId, voidReason: 'error al digitar' }); // the void itself: allowed
      await assert.rejects(() => change({ voidedAt: null, voidedById: null, voidReason: null }), TRIGGER_ABORT, 'no se des-anula');
      await assert.rejects(() => change({ voidReason: 'otro motivo' }), TRIGGER_ABORT, 'el motivo no cambia después');
      const after = await app.prisma.cashEntry.findUniqueOrThrow({ where: { id: entry.id } });
      assert.equal(after.voidReason, 'error al digitar');
      assert.equal(after.amount, -1000);
    });

    it('los días cerrados no se borran y un movimiento de valor 0 no se crea', async () => {
      await assert.rejects(() => app.prisma.cashDay.delete({ where: { day: D0 } }));
      await assert.rejects(() =>
        app.prisma.cashEntry.create({
          data: { day: TODAY, type: 'EXPENSE', accountId: id['Efectivo'] as string, amount: 0, source: 'MANUAL', createdById: app.ids.adminId },
        }),
      );
    });

    it('el almuerzo configurado cambia el valor de los siguientes cierres', async () => {
      const res = await app.request<Overview & { lunchAmount: number }>('PATCH', '/cash/settings', { lunchAmount: 12000 });
      assert.equal(res.status, 200);
      assert.equal(res.body.lunchAmount, 12000);
      assert.equal((await app.request('PATCH', '/cash/settings', { lunchAmount: -1 })).status, 400);
    });
  });
});
