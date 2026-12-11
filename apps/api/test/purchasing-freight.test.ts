import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { bogotaDay, type DayView, type MonthView } from '@maxi/shared';
import { createProduct } from './helpers/factories';
import { startTestApp, type TestApp } from './helpers/test-app';

interface OrderBody {
  id: string;
  lines: Array<{ id: string; productId: string }>;
}

const TODAY = bogotaDay(new Date());

/**
 * Recepción con la factura FEM 482440 de ABIN (2026-12-11, decisión del usuario): 7 renglones con 20 % de descuento, flete de
 * 32.000 (que también paga IVA) y total 842.806. La cuenta por pagar queda con el total EXACTO de la factura y el flete con su IVA
 * (38.080) es gasto del día en el cierre de caja (y del mes), sin mover plata.
 */
describe('recepción con flete (factura de ABIN)', () => {
  let app: TestApp;
  // [valor unitario de la factura, cantidad]
  const ABIN: Array<[number, number]> = [
    [103140, 1],
    [75450, 1],
    [103140, 1],
    [75450, 1],
    [76900, 4],
    [41710, 1],
    [46270, 3],
  ];

  before(async () => {
    app = await startTestApp();
    await app.prisma.pricingRule.create({ data: { supplierId: app.ids.supplier, discountPct: 0.2 } });
    const cash = (await app.prisma.paymentAccount.findFirstOrThrow({ where: { name: 'Efectivo' } })).id;
    const setup = await app.request('POST', '/cash/setup', { openingDate: TODAY, lunchAmount: 10000, balances: [{ accountId: cash, amount: 1000000 }] });
    assert.equal(setup.status, 201, JSON.stringify(setup.body));
  });
  after(async () => {
    await app.close();
  });

  /** Un pedido a ABIN con los 7 productos de la factura (pedidos al precio viejo de 100.000). */
  const abinOrder = async () => {
    const products = [];
    for (const [, quantity] of ABIN) products.push({ product: await createProduct(app, { supplierId: app.ids.supplier, costGross: 100000 }), quantity });
    const order = await app.request<OrderBody>('POST', '/purchase-orders', {
      supplierId: app.ids.supplier,
      lines: products.map((p) => ({ productId: p.product.id, quantity: p.quantity })),
    });
    assert.equal(order.status, 201, JSON.stringify(order.body));
    const lines = products.map((p, i) => ({
      lineId: order.body.lines.find((l) => l.productId === p.product.id)?.id,
      quantity: p.quantity,
      costGross: ABIN[i]?.[0],
    }));
    return { order: order.body, lines };
  };

  it('la cuenta por pagar queda con el total exacto de la factura y el flete es gasto del día', async () => {
    const { order, lines } = await abinOrder();
    const res = await app.request('POST', `/purchase-orders/${order.id}/receive`, { lines, freight: 32000 });
    assert.equal(res.status, 200, JSON.stringify(res.body));

    const bills = await app.prisma.payable.findMany({ where: { purchaseOrderId: order.id, status: { not: 'VOID' } } });
    assert.equal(bills.length, 1);
    assert.equal(bills[0]?.amount, 842806);

    const freight = await app.prisma.purchaseFreight.findFirstOrThrow({ where: { purchaseOrderId: order.id } });
    assert.deepEqual([freight.freight, freight.iva, freight.amount, freight.day], [32000, 6080, 38080, TODAY]);

    // El flete no mueve plata hoy: es gasto del día en la utilidad (la factura se paga después y no es gasto).
    const day = (await app.request<DayView>('GET', `/cash/days/${TODAY}`)).body;
    assert.equal(day.profit.expenses.expensesFreight, 38080);
    const month = (await app.request<MonthView>('GET', `/cash/months/${TODAY.slice(0, 7)}`)).body;
    assert.equal(month.figures.expensesFreight, 38080);
    assert.equal(await app.prisma.cashEntry.count(), 0);
  });

  it('sin flete, la factura es la mercancía con su IVA y no hay gasto', async () => {
    const { order, lines } = await abinOrder();
    const res = await app.request('POST', `/purchase-orders/${order.id}/receive`, { lines });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const bill = await app.prisma.payable.findFirstOrThrow({ where: { purchaseOrderId: order.id } });
    assert.equal(bill.amount, 804726); // 676.240 + 19 % (sin redondear por unidad)
    assert.equal(await app.prisma.purchaseFreight.count({ where: { purchaseOrderId: order.id } }), 0);
  });

  it('el flete va con mercancía: sin nada recibido se rechaza', async () => {
    const { order, lines } = await abinOrder();
    const res = await app.request('POST', `/purchase-orders/${order.id}/receive`, {
      lines: [{ lineId: lines[0]?.lineId, quantity: 0, closeRest: true }],
      freight: 5000,
    });
    assert.equal(res.status, 400);
  });

  it('si la factura del pedido ya está pagada, el flete de otra entrega va en una factura aparte', async () => {
    const { order, lines } = await abinOrder();
    const first = lines.slice(0, 1);
    assert.equal((await app.request('POST', `/purchase-orders/${order.id}/receive`, { lines: first })).status, 200);
    // El dueño saldó la factura de la primera entrega: deja de ser «valor estimado».
    const bill = await app.prisma.payable.findFirstOrThrow({ where: { purchaseOrderId: order.id } });
    await app.prisma.payable.update({ where: { id: bill.id }, data: { description: 'PEDIDO PAGADO', status: 'PAID', paidTotal: bill.amount } });

    const res = await app.request('POST', `/purchase-orders/${order.id}/receive`, { lines: lines.slice(1, 2), freight: 10000 });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const freightBill = await app.prisma.payable.findFirstOrThrow({ where: { purchaseOrderId: order.id, description: { startsWith: 'FLETE' } } });
    assert.equal(freightBill.amount, 11900);
  });

  // Va de último: el día cerrado no se puede borrar (trigger).
  it('con la caja de hoy cerrada no se registra un flete', async () => {
    const { order, lines } = await abinOrder();
    await app.prisma.cashDay.create({ data: { day: TODAY, status: 'CLOSED', closedAt: new Date() } });
    const res = await app.request<{ message: string }>('POST', `/purchase-orders/${order.id}/receive`, { lines, freight: 32000 });
    assert.equal(res.status, 422);
    assert.match(res.body.message, /registrar un flete/);
  });
});
