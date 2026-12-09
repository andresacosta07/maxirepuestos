import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { addDays, bogotaDay } from '@maxi/shared';
import { createProduct } from './helpers/factories';
import { startTestApp, type TestApp } from './helpers/test-app';

/**
 * Pedidos DE CONTADO y pedir cualquier producto (2026-12-09, decisiones del usuario):
 * - al proveedor de contado se le paga al hacer el pedido: la factura nace con el pedido, con el valor real, y puede pagarse ya;
 * - al recibir no se crea otra factura; al cancelar sin que llegue nada, la factura sin pagar se anula y la pagada queda como
 *   «el proveedor debe devolver»;
 * - se puede pedir cualquier producto del proveedor (aunque no esté en «Por pedir»), nunca uno de otro proveedor;
 * - lo que ya está pedido sale de «Por pedir».
 */

interface OrderBody {
  id: string;
  code: string;
  status: string;
  supplier: { prepaid: boolean };
  lines: Array<{ id: string; productId: string }>;
  prepaid: { payableId: string; amount: number; paid: number; status: string; owed: number } | null;
}

interface PayableBody {
  id: string;
  description: string;
  amount: number;
  paidTotal: number;
  status: string;
  reference: string | null;
  invoiceDate: string | null;
  purchaseOrderId: string | null;
}

interface DayView {
  accounts: Array<{ name: string; openingBalance: number; salesIn: number; manualIn: number; manualOut: number }>;
  entries: Array<{ type: string; accountName: string; amount: number; note: string | null }>;
}

const TODAY = bogotaDay(new Date());

describe('pedidos de contado', () => {
  let app: TestApp;
  let efectivo: string;
  let nequi: string;

  before(async () => {
    app = await startTestApp();
    efectivo = (await app.prisma.paymentAccount.findFirstOrThrow({ where: { name: 'Efectivo' } })).id;
    nequi = (await app.prisma.paymentAccount.findFirstOrThrow({ where: { name: 'Nequi Andres' } })).id;
    const setup = await app.request('POST', '/cash/setup', {
      openingDate: addDays(TODAY, -1),
      lunchAmount: 10000,
      balances: [{ accountId: efectivo, amount: 2_000_000 }],
    });
    assert.equal(setup.status, 201, JSON.stringify(setup.body));
  });
  after(async () => {
    await app.close();
  });

  const product = (overrides: Record<string, unknown> = {}) =>
    createProduct(app, { supplierId: app.ids.supplier, costGross: 100000, stockMin: 1, targetStock: 2, initialStock: 0, ...overrides });
  const createOrder = (body: Record<string, unknown>) => app.request<OrderBody & { message: string }>('POST', '/purchase-orders', body);
  const billsOf = async (orderId: string) =>
    (await app.request<{ items: PayableBody[] }>('GET', '/payables?status=ALL')).body.items.filter((b) => b.purchaseOrderId === orderId);
  const cash = async () => {
    const view = (await app.request<DayView>('GET', `/cash/days/${TODAY}`)).body;
    const a = view.accounts.find((x) => x.name === 'Efectivo');
    return { balance: a ? a.openingBalance + a.salesIn + a.manualIn - a.manualOut : NaN, entries: view.entries };
  };

  it('el proveedor se marca «de contado» en Configuración', async () => {
    const res = await app.request<{ prepaid: boolean }>('PATCH', `/catalogs/suppliers/${app.ids.supplier}`, { prepaid: true });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.prepaid, true);
    const list = await app.request<Array<{ id: string; prepaid: boolean }>>('GET', '/catalogs/suppliers');
    assert.equal(list.body.find((s) => s.id === app.ids.supplier)?.prepaid, true);
    assert.equal(list.body.find((s) => s.id === app.ids.otherSupplier)?.prepaid, false, 'los demás siguen a crédito');
  });

  it('pagado al hacer el pedido: la factura nace con el valor real, PAGADA, y sale la plata de la cuenta', async () => {
    const p = await product();
    const before = await cash();
    const res = await createOrder({
      supplierId: app.ids.supplier,
      lines: [{ productId: p.id, quantity: 3 }],
      prepayment: { amount: 350_000, invoiceDate: TODAY, reference: 'FAC-77', payFromAccountId: efectivo },
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.supplier.prepaid, true);
    assert.deepEqual({ ...res.body.prepaid, payableId: undefined }, { payableId: undefined, amount: 350_000, paid: 350_000, status: 'PAID', owed: 0 });

    const [bill, ...others] = await billsOf(res.body.id);
    assert.equal(others.length, 0);
    assert.deepEqual(
      { description: bill?.description, amount: bill?.amount, paid: bill?.paidTotal, status: bill?.status, ref: bill?.reference, date: bill?.invoiceDate },
      { description: `PEDIDO ${res.body.code} (DE CONTADO)`, amount: 350_000, paid: 350_000, status: 'PAID', ref: 'FAC-77', date: TODAY },
    );
    const after = await cash();
    assert.equal(after.balance, before.balance - 350_000, 'el efectivo baja lo pagado');
    assert.ok(after.entries.some((e) => e.type === 'BILL_PAYMENT' && e.amount === -350_000 && e.accountName === 'Efectivo'));

    // Al llegar la mercancía NO se crea otra factura (ni la estimada).
    const received = await app.request('POST', `/purchase-orders/${res.body.id}/receive`, { lines: [{ lineId: res.body.lines[0]?.id, quantity: 3 }] });
    assert.equal(received.status, 200, JSON.stringify(received.body));
    assert.equal((await billsOf(res.body.id)).length, 1, 'sigue siendo una sola factura');
  });

  it('sin «Pagar ya» la factura queda por pagar y no sale plata', async () => {
    const p = await product();
    const before = await cash();
    const res = await createOrder({ supplierId: app.ids.supplier, lines: [{ productId: p.id, quantity: 1 }], prepayment: { amount: 120_000 } });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.prepaid?.status, 'OPEN');
    assert.equal((await cash()).balance, before.balance);
  });

  it('sin saldo no sale plata: no se guarda ni el pedido ni la factura', async () => {
    const p = await product();
    const count = await app.prisma.purchaseOrder.count();
    const res = await createOrder({
      supplierId: app.ids.supplier,
      lines: [{ productId: p.id, quantity: 1 }],
      prepayment: { amount: 50_000, payFromAccountId: nequi },
    });
    assert.equal(res.status, 422, JSON.stringify(res.body));
    assert.match(res.body.message, /^Nequi Andres no tiene saldo suficiente/);
    assert.equal(await app.prisma.purchaseOrder.count(), count, 'todo o nada');
  });

  it('la fecha de la factura no puede ser futura', async () => {
    const p = await product();
    const res = await createOrder({
      supplierId: app.ids.supplier,
      lines: [{ productId: p.id, quantity: 1 }],
      prepayment: { amount: 50_000, invoiceDate: addDays(TODAY, 1) },
    });
    assert.equal(res.status, 422, JSON.stringify(res.body));
  });

  it('cancelado sin que llegue nada: la factura SIN pagar se anula sola', async () => {
    const p = await product();
    const order = (await createOrder({ supplierId: app.ids.supplier, lines: [{ productId: p.id, quantity: 2 }], prepayment: { amount: 200_000 } })).body;
    const cancelled = await app.request<OrderBody>('POST', `/purchase-orders/${order.id}/cancel`, {});
    assert.equal(cancelled.status, 200, JSON.stringify(cancelled.body));
    const [bill] = await billsOf(order.id);
    assert.equal(bill?.status, 'VOID');
    assert.equal(cancelled.body.prepaid, null, 'ya no hay factura de contado vigente');
  });

  it('cancelado con la factura PAGADA: no se toca y el pedido dice que el proveedor debe devolver todo', async () => {
    const p = await product();
    const before = await cash();
    const order = (
      await createOrder({
        supplierId: app.ids.supplier,
        lines: [{ productId: p.id, quantity: 2 }],
        prepayment: { amount: 240_000, payFromAccountId: efectivo },
      })
    ).body;
    const cancelled = await app.request<OrderBody>('POST', `/purchase-orders/${order.id}/cancel`, {});
    assert.equal(cancelled.body.prepaid?.status, 'PAID');
    assert.equal(cancelled.body.prepaid?.owed, 240_000);
    assert.equal((await cash()).balance, before.balance - 240_000, 'no hay movimientos automáticos de plata');
    const list = await app.request<{ items: Array<{ id: string; supplierOwes: number }> }>('GET', '/purchase-orders?pageSize=100');
    assert.equal(list.body.items.find((o) => o.id === order.id)?.supplierOwes, 240_000);
  });

  it('«No llegó» en un producto pagado: el proveedor debe la parte de ese producto', async () => {
    const a = await product({ costGross: 100000 });
    const b = await product({ costGross: 100000 });
    const order = (
      await createOrder({
        supplierId: app.ids.supplier,
        lines: [
          { productId: a.id, quantity: 1 },
          { productId: b.id, quantity: 1 },
        ],
        prepayment: { amount: 238_000, payFromAccountId: efectivo },
      })
    ).body;
    const lineOf = (id: string) => order.lines.find((l) => l.productId === id)?.id;
    const res = await app.request<OrderBody>('POST', `/purchase-orders/${order.id}/receive`, {
      lines: [
        { lineId: lineOf(a.id), quantity: 1 },
        { lineId: lineOf(b.id), quantity: 0, closeRest: true },
      ],
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.status, 'RECEIVED');
    assert.equal(res.body.prepaid?.owed, 119_000);
  });

  // Va de último: deja la caja de hoy cerrada.
  it('caja de hoy cerrada: no se paga el pedido', async () => {
    const p = await product();
    await app.prisma.cashDay.create({ data: { day: TODAY, status: 'CLOSED', closedById: app.ids.adminId, closedAt: new Date() } });
    const res = await createOrder({
      supplierId: app.ids.supplier,
      lines: [{ productId: p.id, quantity: 1 }],
      prepayment: { amount: 10_000, payFromAccountId: efectivo },
    });
    assert.equal(res.status, 422, JSON.stringify(res.body));
    assert.match(res.body.message, /cerrado/);
  });
});

describe('pedir cualquier producto del proveedor', () => {
  let app: TestApp;

  before(async () => {
    app = await startTestApp();
  });
  after(async () => {
    await app.close();
  });

  const suggestion = async (productId: string) => {
    const res = await app.request<{ groups: Array<{ items: Array<{ productId: string; covered: boolean }> }> }>(
      'GET',
      '/replenishment/suggestions?includeShortfall=true',
    );
    return res.body.groups.flatMap((g) => g.items).find((i) => i.productId === productId);
  };

  it('se puede pedir un producto con stock suficiente (que no está en «Por pedir»)', async () => {
    const full = await createProduct(app, { supplierId: app.ids.supplier, stockMin: 1, targetStock: 2, initialStock: 5 });
    const res = await app.request('POST', '/purchase-orders', { supplierId: app.ids.supplier, lines: [{ productId: full.id, quantity: 4 }] });
    assert.equal(res.status, 201, JSON.stringify(res.body));
  });

  it('no se puede pedir un producto de otro proveedor; uno sin proveedor sí', async () => {
    const other = await createProduct(app, { supplierId: app.ids.otherSupplier });
    const rejected = await app.request<{ message: string }>('POST', '/purchase-orders', {
      supplierId: app.ids.supplier,
      lines: [{ productId: other.id, quantity: 1 }],
    });
    assert.equal(rejected.status, 422, JSON.stringify(rejected.body));
    assert.match(rejected.body.message, /otro proveedor/);

    const orphan = await createProduct(app, { supplierId: null });
    const ok = await app.request('POST', '/purchase-orders', { supplierId: app.ids.supplier, lines: [{ productId: orphan.id, quantity: 1 }] });
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
  });

  it('lo pedido sale de «Por pedir» aunque no llegue al objetivo, y vuelve si se cancela', async () => {
    const low = await createProduct(app, { supplierId: app.ids.supplier, stockMin: 2, targetStock: 6, initialStock: 0 });
    assert.equal((await suggestion(low.id))?.covered, false);
    const order = await app.request<{ id: string }>('POST', '/purchase-orders', { supplierId: app.ids.supplier, lines: [{ productId: low.id, quantity: 1 }] });
    assert.equal((await suggestion(low.id))?.covered, true, '1 de 6 ya basta para sacarlo de la lista');
    await app.request('POST', `/purchase-orders/${order.body.id}/cancel`, {});
    assert.equal((await suggestion(low.id))?.covered, false);
  });
});
