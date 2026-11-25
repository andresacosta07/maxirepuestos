import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { addDays, bogotaDay } from '@maxi/shared';
import { createProduct, move } from './helpers/factories';
import { startTestApp, type TestApp } from './helpers/test-app';

interface PayableBody {
  id: string;
  kind: string;
  description: string;
  amount: number;
  paidTotal: number;
  balance: number;
  status: string;
  dueDate: string | null;
  supplier: { name: string } | null;
  payments: Array<{ id: string; amount: number; account: string; day: string }>;
  reach?: { covered: boolean; shortfall: number } | null;
  daysToDue?: number | null;
}

interface ListBody {
  items: PayableBody[];
  summary: { openCount: number; openTotal: number; overdueTotal: number; soonTotal: number; available: number | null; soldCostThisMonth: number };
  accounts: Array<{ id: string; name: string; balance: number }>;
}

const TODAY = bogotaDay(new Date());

describe('cuentas por pagar', () => {
  let app: TestApp;
  const id: Record<string, string> = {};

  before(async () => {
    app = await startTestApp();
    for (const name of ['Efectivo', 'Cuenta Juan', 'Nequi Andres']) id[name] = (await app.prisma.paymentAccount.findFirstOrThrow({ where: { name } })).id;
  });
  after(async () => {
    await app.close();
  });

  const list = async (query = '') => (await app.request<ListBody>('GET', `/payables${query}`)).body;
  const create = (body: Record<string, unknown>) => app.request<PayableBody>('POST', '/payables', body);
  const pay = (payableId: string, body: Record<string, unknown>) => app.request<PayableBody>('POST', `/payables/${payableId}/pay`, body);

  describe('antes de empezar y permisos', () => {
    it('solo el administrador entra', async () => {
      for (const [method, path] of [
        ['GET', '/payables'],
        ['POST', '/payables'],
        ['GET', '/payables/recurring'],
        ['POST', '/payables/recurring/generate'],
      ] as const) {
        assert.equal((await app.vendedor.request(method, path, method === 'POST' ? {} : undefined)).status, 403, path);
        assert.equal((await app.newClient().request(method, path, method === 'POST' ? {} : undefined)).status, 401, path);
      }
    });

    it('sin saldos iniciales se pueden registrar facturas, pero no pagarlas, y no hay plata disponible que mostrar', async () => {
      const bill = await create({ kind: 'RENT', description: 'arriendo del local', amount: 1500000, dueDate: addDays(TODAY, 3) });
      assert.equal(bill.status, 201, JSON.stringify(bill.body));
      assert.equal((await list()).summary.available, null);
      assert.equal((await pay(bill.body.id, { accountId: id['Efectivo'], amount: 100000 })).status, 422);
    });
  });

  describe('facturas y capacidad de pago', () => {
    let rent: PayableBody;
    let light: PayableBody;
    let invoice: PayableBody;

    before(async () => {
      await app.request('POST', '/cash/setup', {
        openingDate: TODAY,
        lunchAmount: 10000,
        balances: [
          { accountId: id['Efectivo'], amount: 1000000 },
          { accountId: id['Cuenta Juan'], amount: 2000000 },
        ],
      });
      rent = (await list()).items[0] as PayableBody;
      light = (await create({ kind: 'UTILITY', description: 'energía noviembre', amount: 200000, dueDate: addDays(TODAY, 1) })).body;
      invoice = (
        await create({
          kind: 'SUPPLIER_INVOICE',
          description: 'factura abin 123',
          reference: 'F-123',
          supplierId: app.ids.supplier,
          amount: 4000000,
          dueDate: addDays(TODAY, 10),
        })
      ).body;
    });

    it('valida: la factura de proveedor lleva proveedor que exista; los demás pagos no; el pedido debe ser de ese proveedor', async () => {
      assert.equal((await create({ kind: 'SUPPLIER_INVOICE', description: 'sin proveedor', amount: 1000 })).status, 400);
      assert.equal((await create({ kind: 'RENT', description: 'con proveedor', amount: 1000, supplierId: app.ids.supplier })).status, 400);
      assert.equal((await create({ kind: 'SUPPLIER_INVOICE', description: 'proveedor falso', amount: 1000, supplierId: 'no-existe' })).status, 422);
      assert.equal(
        (await create({ kind: 'SUPPLIER_INVOICE', description: 'pedido falso', amount: 1000, supplierId: app.ids.supplier, purchaseOrderId: 'no-existe' }))
          .status,
        422,
      );
      assert.equal((await create({ kind: 'OTHER', description: 'valor cero', amount: 0 })).status, 400);
      assert.equal(invoice.supplier?.name, 'ABIN');
      assert.equal(invoice.description, 'FACTURA ABIN 123');
    });

    it('ordena por fecha límite y muestra a cuáles alcanza la plata (la que no cabe no deja pasar a las siguientes)', async () => {
      const product = await createProduct(app, { costGross: 100000 });
      await move(app, product.id, 'IN', 5);
      const cash = id['Efectivo'] as string;
      const sale = await app.vendedor.request('POST', '/sales', {
        lines: [{ type: 'PRODUCT', productId: product.id, quantity: 1, unitPrice: 173000 }],
        payments: [{ accountId: cash, amount: 173000 }],
      });
      assert.equal(sale.status, 201);

      const body = await list();
      assert.deepEqual(
        body.items.map((b) => b.description),
        ['ENERGÍA NOVIEMBRE', 'ARRIENDO DEL LOCAL', 'FACTURA ABIN 123'],
      );
      assert.equal(body.summary.available, 3173000, 'efectivo + cuentas, con la venta de hoy');
      assert.deepEqual({ count: body.summary.openCount, total: body.summary.openTotal }, { count: 3, total: 5700000 });
      assert.equal(body.summary.soldCostThisMonth, 119000, 'el costo de lo vendido este mes, guardado para pagar facturas');
      const reach = Object.fromEntries(body.items.map((b) => [b.description, b.reach]));
      assert.deepEqual(reach['ENERGÍA NOVIEMBRE'], { covered: true, shortfall: 0 });
      assert.deepEqual(reach['ARRIENDO DEL LOCAL'], { covered: true, shortfall: 0 });
      assert.deepEqual(reach['FACTURA ABIN 123'], { covered: false, shortfall: 5700000 - 3173000 });
      assert.equal(body.items[0]?.daysToDue, 1);
    });

    it('filtra por estado y busca por descripción, referencia o proveedor', async () => {
      assert.deepEqual(
        (await list('?q=abin')).items.map((b) => b.id),
        [invoice.id],
      );
      assert.deepEqual(
        (await list('?q=F-123')).items.map((b) => b.id),
        [invoice.id],
      );
      assert.deepEqual(
        (await list('?q=arriendo')).items.map((b) => b.id),
        [rent.id],
      );
      assert.equal((await list('?status=PAID')).items.length, 0);
      assert.equal((await app.request('GET', '/payables?status=BORRADA')).status, 400);
    });

    it('pagar: la plata sale de la cuenta que se elige, baja su saldo y queda en los movimientos del día', async () => {
      const res = await pay(light.id, { accountId: id['Cuenta Juan'], amount: 200000 });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.deepEqual({ status: res.body.status, paid: res.body.paidTotal, balance: res.body.balance }, { status: 'PAID', paid: 200000, balance: 0 });
      assert.deepEqual(
        res.body.payments.map((p) => [p.account, p.amount, p.day]),
        [['Cuenta Juan', 200000, TODAY]],
      );

      const after = await list();
      assert.equal(after.accounts.find((a) => a.name === 'Cuenta Juan')?.balance, 1800000);
      assert.equal(after.summary.available, 3173000 - 200000);
      const day = (
        await app.request<{ entries: Array<{ type: string; accountName: string; amount: number }>; accounts: Array<{ name: string; manualOut: number }> }>(
          'GET',
          `/cash/days/${TODAY}`,
        )
      ).body;
      assert.deepEqual(
        day.entries.filter((e) => e.type === 'BILL_PAYMENT').map((e) => [e.accountName, e.amount]),
        [['Cuenta Juan', -200000]],
      );
      assert.equal(day.accounts.find((a) => a.name === 'Cuenta Juan')?.manualOut, 200000);
    });

    it('pagos parciales: suma hasta completar; rechaza pasarse, cuentas que no existen o inactivas, días futuros y facturas ya pagadas', async () => {
      assert.equal((await pay(rent.id, { accountId: id['Efectivo'], amount: 1500001 })).status, 422);
      assert.equal((await pay(rent.id, { accountId: 'no-existe', amount: 1000 })).status, 422);
      assert.equal((await pay(rent.id, { amount: 1000 })).status, 400, 'siempre se elige la cuenta');
      assert.equal((await pay(rent.id, { accountId: id['Efectivo'], amount: 1000, day: addDays(TODAY, 1) })).status, 422);
      const off = (await app.request<{ id: string }>('POST', '/sales-config/accounts', { name: 'Cuenta vieja' })).body.id;
      await app.request('PATCH', `/sales-config/accounts/${off}`, { isActive: false });
      assert.equal((await pay(rent.id, { accountId: off, amount: 1000 })).status, 422);

      const first = await pay(rent.id, { accountId: id['Efectivo'], amount: 600000, note: 'primera parte' });
      assert.deepEqual({ status: first.body.status, balance: first.body.balance }, { status: 'OPEN', balance: 900000 });
      const second = await pay(rent.id, { accountId: id['Cuenta Juan'], amount: 900000 });
      assert.deepEqual(
        { status: second.body.status, balance: second.body.balance, payments: second.body.payments.length },
        { status: 'PAID', balance: 0, payments: 2 },
      );
      assert.equal((await pay(rent.id, { accountId: id['Efectivo'], amount: 1 })).status, 422, 'ya está pagada');
    });

    it('anular un pago devuelve la plata a la cuenta y la factura vuelve a deber; el pago no se anula desde el cierre de caja', async () => {
      const detail = (await app.request<PayableBody>('GET', `/payables/${rent.id}`)).body;
      const last = detail.payments[1];
      assert.equal((await app.request('POST', `/cash/entries/${last?.id}/void`, { reason: 'por el cierre' })).status, 422);
      const res = await app.request<PayableBody>('POST', `/payables/payments/${last?.id}/void`, { reason: 'me equivoqué de cuenta' });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.deepEqual({ status: res.body.status, paid: res.body.paidTotal }, { status: 'OPEN', paid: 600000 });
      assert.equal((await list()).accounts.find((a) => a.name === 'Cuenta Juan')?.balance, 1800000, 'volvió a la cuenta');
      assert.equal((await app.request('POST', `/payables/payments/${last?.id}/void`, { reason: 'otra vez' })).status, 422);
      assert.equal((await app.request('POST', '/payables/payments/no-existe/void', { reason: 'no existe' })).status, 404);
    });

    it('editar: no se puede bajar el valor por debajo de lo pagado; anular exige que no tenga pagos', async () => {
      assert.equal((await app.request('PATCH', `/payables/${rent.id}`, { amount: 500000 })).status, 422);
      const edited = await app.request<PayableBody>('PATCH', `/payables/${rent.id}`, { amount: 1600000, dueDate: null });
      assert.deepEqual({ amount: edited.body.amount, due: edited.body.dueDate }, { amount: 1600000, due: null });
      assert.equal((await app.request('PATCH', `/payables/${rent.id}`, {})).status, 400);

      assert.equal((await app.request('POST', `/payables/${rent.id}/void`, { reason: 'con pagos' })).status, 422);
      const voided = await app.request<PayableBody>('POST', `/payables/${invoice.id}/void`, { reason: 'la cargué dos veces' });
      assert.equal(voided.body.status, 'VOID');
      assert.equal((await pay(invoice.id, { accountId: id['Efectivo'], amount: 1000 })).status, 422);
      assert.equal((await list()).summary.openCount, 1);
    });

    it('la base de datos no deja borrar facturas ni pagar de más', async () => {
      await assert.rejects(() => app.prisma.payable.delete({ where: { id: rent.id } }));
      await assert.rejects(() => app.prisma.payable.update({ where: { id: rent.id }, data: { paidTotal: 99999999 } }));
    });
  });

  describe('facturas fijas del mes', () => {
    it('se crean, no se repiten y generan las facturas del mes sin duplicar', async () => {
      const month = TODAY.slice(0, 7);
      const arriendo = await app.request<{ id: string; dueDay: number }>('POST', '/payables/recurring', {
        name: 'arriendo bodega',
        kind: 'RENT',
        amount: 1500000,
        dueDay: 5,
      });
      assert.equal(arriendo.status, 201, JSON.stringify(arriendo.body));
      assert.equal((await app.request('POST', '/payables/recurring', { name: 'ARRIENDO BODEGA', kind: 'RENT', amount: 1, dueDay: 5 })).status, 409);
      assert.equal((await app.request('POST', '/payables/recurring', { name: 'internet', kind: 'UTILITY', amount: 90000, dueDay: 31 })).status, 400);
      await app.request('POST', '/payables/recurring', { name: 'internet', kind: 'UTILITY', amount: 90000, dueDay: 10 });
      const old = (await app.request<{ id: string }>('POST', '/payables/recurring', { name: 'servicio viejo', kind: 'OTHER', amount: 10000, dueDay: 1 })).body
        .id;
      await app.request('PATCH', `/payables/recurring/${old}`, { isActive: false });

      const first = await app.request<{ created: number }>('POST', '/payables/recurring/generate', { month });
      assert.equal(first.body.created, 2, 'solo las activas');
      assert.equal((await app.request<{ created: number }>('POST', '/payables/recurring/generate', { month })).body.created, 0, 'no repite el mes');
      const made = (await list()).items.filter((b) => b.dueDate?.startsWith(`${month}-05`) || b.dueDate?.startsWith(`${month}-10`));
      assert.deepEqual(
        made.map((b) => [b.description, b.amount]).sort(),
        [
          ['ARRIENDO BODEGA 2026-11'.replace('2026-11', month), 1500000],
          ['INTERNET ' + month, 90000],
        ].sort(),
      );
      assert.equal((await app.request('POST', '/payables/recurring/generate', { month: '2026-13' })).status, 400);
      assert.equal((await app.request('PATCH', `/payables/recurring/${arriendo.body.id}`, { amount: 1600000 })).status, 200);
    });
  });

  describe('facturas fijas automáticas y aviso antes del corte', () => {
    it('al abrir la app en el mes se crean solas (una sola vez) y el aviso las muestra antes o después de la fecha límite', async () => {
      const water = await app.request<{ id: string }>('POST', '/payables/recurring', { name: 'agua del local', kind: 'UTILITY', amount: 80000, dueDay: 1 });
      assert.equal(water.status, 201, JSON.stringify(water.body));
      const first = await app.request<{ overdue: number; dueSoon: number; items: Array<{ description: string }> }>('GET', '/payables/alerts');
      assert.equal(first.status, 200);
      assert.ok(
        first.body.items.some((i) => i.description.startsWith('AGUA DEL LOCAL')),
        'el aviso incluye la factura del mes',
      );
      await app.request('GET', '/payables/alerts');
      await app.request('GET', '/payables');
      assert.equal(await app.prisma.payable.count({ where: { recurringId: water.body.id } }), 1, 'no se duplica');
      const log = await app.prisma.auditLog.findFirstOrThrow({ where: { action: 'GENERATE' }, orderBy: { createdAt: 'desc' } });
      assert.match(log.changes ?? '', /"automatic":true/);
      assert.equal((await app.vendedor.request('GET', '/payables/alerts')).status, 403);
    });

    it('deshacer un mes generado por error: anula las que no tienen pagos y se pueden volver a generar; el mes actual no', async () => {
      const other = addDays(`${TODAY.slice(0, 7)}-01`, 70).slice(0, 7);
      const made = (await app.request<{ created: number }>('POST', '/payables/recurring/generate', { month: other })).body.created;
      assert.ok(made > 0);
      const undo = await app.request<{ voided: number; withPayments: number }>('POST', '/payables/recurring/undo', { month: other });
      assert.deepEqual(undo.body, { month: other, voided: made, withPayments: 0 } as unknown);
      assert.equal(await app.prisma.payable.count({ where: { period: other, status: 'OPEN' } }), 0);
      assert.equal(
        (await app.request<{ created: number }>('POST', '/payables/recurring/generate', { month: other })).body.created,
        made,
        'se pueden volver a generar',
      );
      assert.equal((await app.request('POST', '/payables/recurring/undo', { month: TODAY.slice(0, 7) })).status, 422);
    });
  });

  describe('facturas de proveedor con valor real distinto al estimado', () => {
    it('saldar: se paga con el valor REAL (más o menos que el estimado) y queda pagada sin la marca de estimado', async () => {
      const supplier = (await app.prisma.supplier.findFirstOrThrow()).id;
      const more = await create({ kind: 'SUPPLIER_INVOICE', description: 'pedido ped-000901 (valor estimado)', supplierId: supplier, amount: 139008 });
      const paidMore = await pay(more.body.id, { accountId: id['Efectivo'], amount: 140000, settle: true });
      assert.equal(paidMore.status, 200, JSON.stringify(paidMore.body));
      assert.deepEqual(
        { status: paidMore.body.status, amount: paidMore.body.amount, balance: paidMore.body.balance, description: paidMore.body.description },
        { status: 'PAID', amount: 140000, balance: 0, description: 'PEDIDO PED-000901' },
      );

      const less = await create({ kind: 'SUPPLIER_INVOICE', description: 'pedido ped-000902', supplierId: supplier, amount: 107100 });
      await pay(less.body.id, { accountId: id['Efectivo'], amount: 100000 }); // first a partial payment
      const settled = await pay(less.body.id, { accountId: id['Cuenta Juan'], amount: 5000, settle: true });
      assert.deepEqual(
        { status: settled.body.status, amount: settled.body.amount, balance: settled.body.balance },
        { status: 'PAID', amount: 105000, balance: 0 },
      );
      const audit = await app.prisma.auditLog.findFirstOrThrow({ where: { entityId: less.body.id, action: 'PAYMENT' }, orderBy: { createdAt: 'desc' } });
      assert.match(audit.changes ?? '', /"estimatedAmount":107100/, 'el valor estimado queda en la auditoría');

      const partial = await create({ kind: 'SUPPLIER_INVOICE', description: 'pedido ped-000903', supplierId: supplier, amount: 50000 });
      assert.equal((await pay(partial.body.id, { accountId: id['Efectivo'], amount: 60000 })).status, 422, 'un abono no se pasa del valor');
    });
  });
});
