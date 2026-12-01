import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { bogotaDay } from '@maxi/shared';
import { payoutDay } from '../src/cash/month.service';
import { createProduct, move } from './helpers/factories';
import { startTestApp, type TestApp } from './helpers/test-app';

const TODAY = bogotaDay(new Date());
const MONTH = '2026-10';
const OCT = { first: '2026-10-29', second: '2026-10-30', third: '2026-10-31' };

interface DayView {
  accounts: Array<{ id: string; name: string; openingBalance: number; salesIn: number; manualIn: number; manualOut: number }>;
  entries: Array<{ type: string; accountName: string; amount: number; source: string }>;
}

interface MonthView {
  month: string;
  status: 'OPEN' | 'CLOSED';
  canClose: boolean;
  blockedReason: string | null;
  canReopen: boolean;
  bonusMonth: boolean;
  investmentKeep: number;
  figures: Record<string, number>;
  utility: number;
  kept: number;
  distributable: number;
  closed: { sellerPay: number; mechanicBonus: number; ownerPay: number; utility: number } | null;
}

describe('cierre de mes', () => {
  let app: TestApp;
  const id: Record<string, string> = {};
  const acc = (name: string) => id[name] as string;

  before(async () => {
    app = await startTestApp();
    for (const name of ['Efectivo', 'Cuenta Juan', 'Mercado Libre', 'Nequi Arturo'])
      id[name] = (await app.prisma.paymentAccount.findFirstOrThrow({ where: { name } })).id;
    await app.request('POST', '/sales-config/mechanics', { name: 'Carlos' });

    // Ventas hechas ahora, pero con fecha del 30 de octubre, para que octubre tenga utilidad que repartir.
    const product = await createProduct(app, { costGross: 100000 }); // costo con IVA 119.000
    await move(app, product.id, 'IN', 5);
    const sell = (body: Record<string, unknown>) => app.request<{ id: string }>('POST', '/sales', body); // el administrador puede poner cualquier precio
    const a = await sell({
      lines: [{ type: 'PRODUCT', productId: product.id, quantity: 1, unitPrice: 2000000 }],
      channel: 'MERCADO_LIBRE',
      commission: 280000,
      payments: [{ accountId: acc('Mercado Libre'), amount: 2000000 }],
    });
    const b = await sell({
      lines: [{ type: 'LABOR', description: 'alineación', unitPrice: 500000 }],
      payments: [{ accountId: acc('Efectivo'), amount: 500000 }],
      customerName: 'juan',
      customerPhone: '3001234567',
      vehiclePlate: 'ABC123',
      vehicleModel: 'spark',
    });
    const c = await sell({
      lines: [{ type: 'USED_PART', description: 'rótula usada', quantity: 1, unitPrice: 60000 }],
      payments: [{ accountId: acc('Efectivo'), amount: 60000 }],
    });
    for (const sale of [a, b, c]) {
      assert.equal(sale.status, 201, JSON.stringify(sale.body));
      await app.prisma.sale.update({ where: { id: sale.body.id }, data: { createdAt: new Date('2026-10-30T15:00:00.000Z') } });
    }

    await app.request('POST', '/cash/setup', {
      openingDate: OCT.first,
      lunchAmount: 10000,
      balances: [
        { accountId: acc('Efectivo'), amount: 5000000 },
        { accountId: acc('Cuenta Juan'), amount: 3000000 },
        { accountId: acc('Mercado Libre'), amount: 0 },
      ],
    });
  });
  after(async () => {
    await app.close();
  });

  const month = async (m = MONTH) => (await app.request<MonthView>('GET', `/cash/months/${m}`)).body;
  const dayView = async (day: string) => (await app.request<DayView>('GET', `/cash/days/${day}`)).body;
  const closeDay = async (day: string, extraOutCash = 0) => {
    const v = await dayView(day);
    const counted = v.accounts.map((a) => ({
      accountId: a.id,
      amount: a.openingBalance + a.salesIn + a.manualIn - a.manualOut - (a.name === 'Efectivo' ? extraOutCash : 0),
    }));
    const mech = (await app.request<{ mechanics: Array<{ amount: number }> }>('GET', `/cash/days/${day}`)).body.mechanics.reduce((sum, m) => sum + m.amount, 0);
    const adjusted = counted.map((c) => (c.accountId === acc('Efectivo') ? { ...c, amount: c.amount - mech } : c));
    return app.request('POST', `/cash/days/${day}/close`, { counted: adjusted, lunchSeller: false, lunchMechanic: false, refunds: [] });
  };

  it('solo el administrador; y un mes no se cierra antes de que termine ni con días sin cerrar', async () => {
    assert.equal((await app.vendedor.request('GET', `/cash/months/${MONTH}`)).status, 403);
    assert.equal((await app.vendedor.request('POST', `/cash/months/${MONTH}/close`, {})).status, 403);
    assert.equal((await app.request('GET', '/cash/months/2026-13')).status, 400);

    const now = await month(TODAY.slice(0, 7));
    assert.equal(now.canClose, false);
    assert.match(now.blockedReason ?? '', /se puede cerrar desde su último día|Faltan días por cerrar/);
    const open = await month();
    assert.equal(open.canClose, false);
    assert.match(open.blockedReason ?? '', /Faltan días por cerrar en ese mes \(el primero: 2026-10-29\)/);
  });

  it('cerrado el MISMO último día del mes, el reparto queda el 1 del mes siguiente (ese día ya está cuadrado); después, el día en que se cierra', () => {
    assert.equal(payoutDay('2026-11', '2026-11-30'), '2026-12-01');
    assert.equal(payoutDay('2026-12', '2026-12-31'), '2027-01-01');
    assert.equal(payoutDay('2026-11', '2026-12-03'), '2026-12-03');
  });

  it('la utilidad suma lo que ganó cada repuesto, los repuestos de segunda y la mano de obra del taller, y resta comisiones y gastos (no las facturas de proveedor)', async () => {
    assert.equal((await closeDay(OCT.first)).status, 200);
    // 30 de octubre: un gasto escrito a mano y el pago al mecánico (lo hace el cierre).
    await app.request('POST', '/cash/entries', { type: 'EXPENSE', day: OCT.second, amount: 20000, note: 'bolsas y aseo' });
    assert.equal((await closeDay(OCT.second)).status, 200);

    // 31 de octubre: el arriendo (gasto del mes) y una factura de proveedor (se paga con el costo de lo vendido: NO es gasto).
    const rent = await app.request<{ id: string }>('POST', '/payables', { kind: 'RENT', description: 'arriendo octubre', amount: 150000 });
    const invoice = await app.request<{ id: string }>('POST', '/payables', {
      kind: 'SUPPLIER_INVOICE',
      description: 'factura abin',
      amount: 400000,
      supplierId: app.ids.supplier,
    });
    assert.equal((await app.request('POST', `/payables/${rent.body.id}/pay`, { accountId: acc('Efectivo'), amount: 150000, day: OCT.third })).status, 200);
    assert.equal(
      (await app.request('POST', `/payables/${invoice.body.id}/pay`, { accountId: acc('Cuenta Juan'), amount: 400000, day: OCT.third })).status,
      200,
    );
    assert.equal((await closeDay(OCT.third)).status, 200);

    const v = await month();
    assert.equal(v.canClose, true, v.blockedReason ?? '');
    assert.deepEqual(
      {
        productsProfit: v.figures.productsProfit,
        usedParts: v.figures.usedParts,
        laborShop: v.figures.laborShop,
        commissions: v.figures.commissions,
        expensesMisc: v.figures.expensesMisc,
        expensesBills: v.figures.expensesBills,
        expensesLunch: v.figures.expensesLunch,
        discrepancy: v.figures.discrepancy,
        expenses: v.figures.expenses,
      },
      {
        productsProfit: 1881000,
        usedParts: 60000,
        laborShop: 250000,
        commissions: 280000,
        expensesMisc: 20000,
        expensesBills: 150000,
        expensesLunch: 0,
        discrepancy: 0,
        expenses: 170000,
      },
    );
    assert.deepEqual(
      { utility: v.utility, kept: v.kept, distributable: v.distributable, keep: v.investmentKeep },
      { utility: 1741000, kept: 500000, distributable: 1241000, keep: 500000 },
    );
    assert.equal(v.bonusMonth, false);
  });

  it('los pagos deben caber en lo que se reparte: el excedente es de los dueños y suma exacto', async () => {
    const post = (body: Record<string, unknown>) => app.request(`POST`, `/cash/months/${MONTH}/close`, body);
    const cash = acc('Efectivo');
    assert.equal((await post({ sellerPay: { accountId: cash, amount: 1241001 }, owner: [] })).status, 422, 'más de lo repartible');
    assert.equal(
      (await post({ sellerPay: { accountId: cash, amount: 600000 }, owner: [{ accountId: cash, amount: 600000 }] })).status,
      422,
      'los dueños deben recibir lo que queda: 641.000',
    );
    assert.equal((await post({ sellerPay: { accountId: cash, amount: 600000 }, owner: [] })).status, 422, 'falta pagar el excedente a los dueños');
    assert.equal(
      (
        await post({
          sellerPay: { accountId: cash, amount: 600000 },
          mechanicBonus: { accountId: cash, amount: 100000 },
          owner: [{ accountId: cash, amount: 541000 }],
        })
      ).status,
      422,
      'la bonificación solo es en junio y diciembre',
    );
    assert.equal((await post({ sellerPay: { accountId: 'no-existe', amount: 600000 }, owner: [{ accountId: cash, amount: 641000 }] })).status, 422);
    assert.equal((await post({ sellerPay: { accountId: cash, amount: 0 }, owner: [] })).status, 400);
    // Sin saldo no sale plata (2026-12-01): Nequi Arturo no tiene nada.
    const empty = await app.request<{ message: string }>('POST', `/cash/months/${MONTH}/close`, {
      sellerPay: { accountId: acc('Nequi Arturo'), amount: 600000 },
      owner: [{ accountId: cash, amount: 641000 }],
    });
    assert.equal(empty.status, 422, 'el pago al vendedor no puede salir de una cuenta sin saldo');
    assert.match(empty.body.message, /^Nequi Arturo no tiene saldo suficiente/);
  });

  it('cierra el mes: paga al vendedor y a los dueños desde las cuentas elegidas y el activo baja en lo pagado', async () => {
    const before = (await app.request<{ totalAsset: number }>('GET', '/cash')).body.totalAsset;
    const outBefore = new Map((await dayView(TODAY)).accounts.map((a) => [a.name, a.manualOut]));
    const res = await app.request<MonthView>('POST', `/cash/months/${MONTH}/close`, {
      sellerPay: { accountId: acc('Efectivo'), amount: 600000 },
      owner: [
        { accountId: acc('Cuenta Juan'), amount: 400000 },
        { accountId: acc('Efectivo'), amount: 241000 },
      ],
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual(
      res.body.closed && { s: res.body.closed.sellerPay, b: res.body.closed.mechanicBonus, o: res.body.closed.ownerPay, u: res.body.closed.utility },
      { s: 600000, b: 0, o: 641000, u: 1741000 },
    );

    const after = (await app.request<{ totalAsset: number }>('GET', '/cash')).body.totalAsset;
    assert.equal(before - after, 1241000, 'lo pagado sale del activo; quedan 500.000 de inversión');
    const today = await dayView(TODAY);
    const payouts = today.entries.filter((e) => e.source === 'MONTH').map((e) => [e.type, e.accountName, e.amount]);
    assert.deepEqual(
      payouts.sort(),
      [
        ['OWNER_WITHDRAWAL', 'Cuenta Juan', -400000],
        ['OWNER_WITHDRAWAL', 'Efectivo', -241000],
        ['SELLER_PAY', 'Efectivo', -600000],
      ].sort(),
    );
    // El «esperado» que muestra la pantalla del cierre diario debe restar estos pagos, igual que el servidor al cerrar el día
    // (antes solo contaba lo escrito a mano y ese día mostraba un descuadre que no existía).
    const outAfter = new Map(today.accounts.map((a) => [a.name, a.manualOut]));
    assert.equal((outAfter.get('Efectivo') ?? 0) - (outBefore.get('Efectivo') ?? 0), 600000 + 241000);
    assert.equal((outAfter.get('Cuenta Juan') ?? 0) - (outBefore.get('Cuenta Juan') ?? 0), 400000);
    assert.equal((await app.request('POST', `/cash/months/${MONTH}/close`, { owner: [] })).status, 422, 'ya está cerrado');

    const list = await app.request<Array<{ month: string; ownerPay: number }>>('GET', '/cash/months');
    assert.deepEqual(
      list.body.map((m) => [m.month, m.ownerPay]),
      [[MONTH, 641000]],
    );
    const log = await app.prisma.auditLog.findFirst({ where: { entity: 'MonthClose', entityId: MONTH, action: 'CLOSE' } });
    assert.match(log?.changes ?? '', /641000/);
  });

  it('los pagos del cierre de mes no se anulan desde la caja diaria; reabrir deshace los pagos y se puede cerrar de nuevo con otros valores', async () => {
    const entry = (await dayView(TODAY)).entries.find((e) => e.source === 'MONTH');
    assert.ok(entry);
    const all = await app.prisma.cashEntry.findMany({ where: { groupId: `MONTH:${MONTH}` } });
    const blocked = await app.request<{ message: string }>('POST', `/cash/entries/${all[0]?.id}/void`, { reason: 'intento' });
    assert.equal(blocked.status, 422);
    assert.match(blocked.body.message, /reabre el mes/);

    assert.equal((await app.request('POST', `/cash/months/${MONTH}/reopen`, {})).status, 400, 'pide motivo');
    assert.equal((await app.vendedor.request('POST', `/cash/months/${MONTH}/reopen`, { reason: 'intento' })).status, 403);
    assert.equal((await app.request('POST', '/cash/months/2026-09/reopen', { reason: 'otro mes' })).status, 422);
    // Un día de un mes cerrado no se puede reabrir: primero se reabre el mes.
    const dayOfClosedMonth = await app.request<{ message: string }>('POST', `/cash/days/${OCT.third}/reopen`, { reason: 'corregir un gasto' });
    assert.equal(dayOfClosedMonth.status, 422);
    assert.match(JSON.stringify(dayOfClosedMonth.body), /reabre primero el cierre de ese mes/);

    const before = (await app.request<{ totalAsset: number }>('GET', '/cash')).body.totalAsset;
    const reopened = await app.request<MonthView>('POST', `/cash/months/${MONTH}/reopen`, { reason: 'el vendedor merece más este mes' });
    assert.equal(reopened.status, 200, JSON.stringify(reopened.body));
    assert.equal(reopened.body.status, 'OPEN');
    assert.equal((await app.request<{ totalAsset: number }>('GET', '/cash')).body.totalAsset - before, 1241000, 'la plata volvió a las cuentas');
    assert.equal((await dayView(TODAY)).entries.filter((e) => e.source === 'MONTH').length, 0);

    const again = await app.request<MonthView>('POST', `/cash/months/${MONTH}/close`, {
      sellerPay: { accountId: acc('Efectivo'), amount: 800000 },
      owner: [{ accountId: acc('Efectivo'), amount: 441000 }],
    });
    assert.equal(again.status, 200, JSON.stringify(again.body));
    assert.deepEqual(again.body.closed && [again.body.closed.sellerPay, again.body.closed.ownerPay], [800000, 441000]);
    const log = await app.prisma.auditLog.findFirst({ where: { entity: 'MonthClose', entityId: MONTH, action: 'REOPEN' } });
    assert.match(log?.changes ?? '', /el vendedor merece más/);
  });

  it('la inversión que se deja es configurable', async () => {
    const res = await app.request<{ investmentKeep: number }>('PATCH', '/cash/settings', { investmentKeep: 700000 });
    assert.equal(res.status, 200);
    assert.equal(res.body.investmentKeep, 700000);
    assert.equal((await app.request('PATCH', '/cash/settings', {})).status, 400);
    assert.equal((await app.request('PATCH', '/cash/settings', { investmentKeep: -1 })).status, 400);
    assert.equal((await app.request('PATCH', '/cash/settings', { investmentKeep: 0 })).status, 200, 'dejar 0 de inversión también es válido');
  });
});
