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
 * (38.080) es gasto en la utilidad (día y mes) el día en que queda PAGADA la factura del pedido que lo lleva (2026-12-12, decisión
 * del usuario): a crédito, cuando se termina de pagar; de contado, el día en que se pagó el pedido (sin crear otra factura).
 */
describe('recepción con flete (factura de ABIN)', () => {
  let app: TestApp;
  let cash: string;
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
    cash = (await app.prisma.paymentAccount.findFirstOrThrow({ where: { name: 'Efectivo' } })).id;
    const setup = await app.request('POST', '/cash/setup', { openingDate: TODAY, lunchAmount: 10000, balances: [{ accountId: cash, amount: 5000000 }] });
    assert.equal(setup.status, 201, JSON.stringify(setup.body));
  });
  after(async () => {
    await app.close();
  });

  const freightToday = async () => (await app.request<DayView>('GET', `/cash/days/${TODAY}`)).body.profit.expenses.expensesFreight;

  /** Un pedido a ABIN con los 7 productos de la factura (pedidos al precio viejo de 100.000); `prepayment` = de contado. */
  const abinOrder = async (prepayment?: { amount: number; payFromAccountId?: string }) => {
    const products = [];
    for (const [, quantity] of ABIN) products.push({ product: await createProduct(app, { supplierId: app.ids.supplier, costGross: 100000 }), quantity });
    const order = await app.request<OrderBody>('POST', '/purchase-orders', {
      supplierId: app.ids.supplier,
      lines: products.map((p) => ({ productId: p.product.id, quantity: p.quantity })),
      ...(prepayment && { prepayment }),
    });
    assert.equal(order.status, 201, JSON.stringify(order.body));
    const lines = products.map((p, i) => ({
      lineId: order.body.lines.find((l) => l.productId === p.product.id)?.id,
      quantity: p.quantity,
      costGross: ABIN[i]?.[0],
    }));
    return { order: order.body, lines };
  };

  it('a crédito: la factura queda con el total exacto y el flete es gasto el día en que se paga (si se anula el pago, ya no)', async () => {
    const { order, lines } = await abinOrder();
    const res = await app.request('POST', `/purchase-orders/${order.id}/receive`, { lines, freight: 32000 });
    assert.equal(res.status, 200, JSON.stringify(res.body));

    const bills = await app.prisma.payable.findMany({ where: { purchaseOrderId: order.id, status: { not: 'VOID' } } });
    assert.equal(bills.length, 1);
    assert.equal(bills[0]?.amount, 842806);

    const freight = await app.prisma.purchaseFreight.findFirstOrThrow({ where: { purchaseOrderId: order.id } });
    assert.deepEqual([freight.freight, freight.iva, freight.amount, freight.day, freight.payableId], [32000, 6080, 38080, TODAY, bills[0]?.id]);

    // Recibir no mueve plata ni es gasto todavía: la factura está por pagar.
    assert.equal(await app.prisma.cashEntry.count(), 0);
    assert.equal(await freightToday(), 0);

    // Un abono no la deja pagada: aún no cuenta.
    const bill = bills[0]?.id ?? '';
    assert.equal((await app.request('POST', `/payables/${bill}/pay`, { accountId: cash, amount: 400000 })).status, 200);
    assert.equal(await freightToday(), 0);
    // Saldada: el flete es gasto de hoy en el día y en el mes (la factura en sí no es gasto).
    const settle = await app.request('POST', `/payables/${bill}/pay`, { accountId: cash, amount: 442806, settle: true });
    assert.equal(settle.status, 200, JSON.stringify(settle.body));
    assert.equal(await freightToday(), 38080);
    const month = (await app.request<MonthView>('GET', `/cash/months/${TODAY.slice(0, 7)}`)).body;
    assert.equal(month.figures.expensesFreight, 38080);
    assert.equal(month.figures.expensesBills, 0);

    // Se anula el pago que la saldó: vuelve a quedar por pagar y el flete deja de contar.
    const last = await app.prisma.cashEntry.findFirstOrThrow({ where: { payableId: bill, amount: -442806 } });
    assert.equal((await app.request('POST', `/payables/payments/${last.id}/void`, { reason: 'Prueba' })).status, 200);
    assert.equal(await freightToday(), 0);
  });

  it('de contado: no crea otra factura y el flete cuenta el día en que se pagó el pedido', async () => {
    const before = await freightToday();
    const { order, lines } = await abinOrder({ amount: 880000, payFromAccountId: cash });
    const res = await app.request('POST', `/purchase-orders/${order.id}/receive`, { lines, freight: 32000 });
    assert.equal(res.status, 200, JSON.stringify(res.body));

    const bills = await app.prisma.payable.findMany({ where: { purchaseOrderId: order.id } });
    assert.equal(bills.length, 1, 'solo la factura de contado');
    assert.deepEqual([bills[0]?.amount, bills[0]?.status], [880000, 'PAID']);
    const freight = await app.prisma.purchaseFreight.findFirstOrThrow({ where: { purchaseOrderId: order.id } });
    assert.equal(freight.payableId, bills[0]?.id);
    assert.equal(await freightToday(), before + 38080);
  });

  it('de contado sin pagar: el flete espera al pago del pedido', async () => {
    const before = await freightToday();
    const { order, lines } = await abinOrder({ amount: 880000 });
    assert.equal((await app.request('POST', `/purchase-orders/${order.id}/receive`, { lines, freight: 32000 })).status, 200);
    assert.equal(await app.prisma.payable.count({ where: { purchaseOrderId: order.id } }), 1);
    assert.equal(await freightToday(), before);
    const bill = await app.prisma.payable.findFirstOrThrow({ where: { purchaseOrderId: order.id } });
    assert.equal((await app.request('POST', `/payables/${bill.id}/pay`, { accountId: cash, amount: 880000, settle: true })).status, 200);
    assert.equal(await freightToday(), before + 38080);
  });

  /** Un pedido de contado cuya factura se pagó en un mes que ya está cerrado. */
  const prepaidOnClosedMonth = async () => {
    const order = await abinOrder({ amount: 880000 });
    const bill = await app.prisma.payable.findFirstOrThrow({ where: { purchaseOrderId: order.order.id } });
    const user = (await app.prisma.user.findFirstOrThrow({ where: { role: 'ADMIN' } })).id;
    await app.prisma.cashEntry.create({
      data: { day: '2026-01-15', type: 'BILL_PAYMENT', accountId: cash, amount: -880000, source: 'MANUAL', payableId: bill.id, createdById: user },
    });
    await app.prisma.payable.update({ where: { id: bill.id }, data: { status: 'PAID', paidTotal: 880000 } });
    const zero = { productsProfit: 0, usedParts: 0, laborShop: 0, commissions: 0, expenses: 0, discrepancy: 0, utility: 0 };
    const payouts = { investmentKept: 0, sellerPay: 0, mechanicBonus: 0, ownerPay: 0 };
    await app.prisma.monthClose.upsert({
      where: { month: '2026-01' },
      update: {},
      create: { month: '2026-01', status: 'CLOSED', day: '2026-01-31', ...zero, ...payouts },
    });
    return order;
  };

  it('de contado pagado en un mes cerrado: el flete cuenta hoy (el mes cerrado no cambia)', async () => {
    const before = await freightToday();
    const { order, lines } = await prepaidOnClosedMonth();
    assert.equal((await app.request('POST', `/purchase-orders/${order.id}/receive`, { lines, freight: 32000 })).status, 200);
    const freight = await app.prisma.purchaseFreight.findFirstOrThrow({ where: { purchaseOrderId: order.id } });
    assert.equal(freight.payableId, null);
    assert.equal(await freightToday(), before + 38080);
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
    const freight = await app.prisma.purchaseFreight.findFirstOrThrow({ where: { purchaseOrderId: order.id } });
    assert.equal(freight.payableId, freightBill.id);
  });

  // Va de último: el día cerrado no se puede borrar (trigger).
  it('con la caja de hoy cerrada: a crédito sí se recibe con flete; un flete que contaría hoy, no', async () => {
    const credit = await abinOrder();
    const closedMonth = await prepaidOnClosedMonth();
    await app.prisma.cashDay.create({ data: { day: TODAY, status: 'CLOSED', closedAt: new Date() } });
    const ok = await app.request('POST', `/purchase-orders/${credit.order.id}/receive`, { lines: credit.lines, freight: 32000 });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    const res = await app.request<{ message: string }>('POST', `/purchase-orders/${closedMonth.order.id}/receive`, {
      lines: closedMonth.lines,
      freight: 32000,
    });
    assert.equal(res.status, 422);
    assert.match(res.body.message, /registrar un flete/);
  });
});
