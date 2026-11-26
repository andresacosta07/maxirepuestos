import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createProduct, move } from './helpers/factories';
import { startTestApp, type TestApp } from './helpers/test-app';

interface OrderBody {
  id: string;
  code: string;
  lines: Array<{ id: string; productId: string }>;
}

interface PayableBody {
  id: string;
  kind: string;
  description: string;
  amount: number;
  status: string;
  supplier: { name: string } | null;
  purchaseOrderId: string | null;
}

describe('al recibir un pedido se crea la factura por pagar', () => {
  let app: TestApp;
  let productId: string;

  before(async () => {
    app = await startTestApp();
    productId = (await createProduct(app, { costGross: 100000, supplierId: app.ids.supplier })).id; // cost with VAT 119.000
  });
  after(async () => {
    await app.close();
  });

  const order = async (quantity: number) => {
    const res = await app.request<OrderBody>('POST', '/purchase-orders', { supplierId: app.ids.supplier, lines: [{ productId, quantity }] });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return res.body;
  };
  const bills = async () => (await app.request<{ items: PayableBody[] }>('GET', '/payables?status=ALL')).body.items;
  const receive = (o: OrderBody, quantity: number) =>
    app.request('POST', `/purchase-orders/${o.id}/receive`, { lines: [{ lineId: o.lines[0]?.id, quantity }] });

  it('al crear el pedido todavía no se debe nada; al recibirlo se crea la factura estimada con el valor de lo que llegó', async () => {
    const o = await order(5);
    assert.equal((await bills()).length, 0);

    assert.equal((await receive(o, 5)).status, 200);
    const [bill] = await bills();
    assert.ok(bill);
    assert.deepEqual(
      { kind: bill.kind, amount: bill.amount, status: bill.status, supplier: bill.supplier?.name, order: bill.purchaseOrderId },
      { kind: 'SUPPLIER_INVOICE', amount: 5 * 119000, status: 'OPEN', supplier: 'ABIN', order: o.id },
    );
    assert.match(bill.description, new RegExp(`^PEDIDO ${o.code} \\(VALOR ESTIMADO\\)$`));
  });

  it('una recepción parcial suma a la misma factura mientras no esté pagada', async () => {
    const o = await order(10);
    await receive(o, 4);
    const first = (await bills()).find((b) => b.purchaseOrderId === o.id);
    assert.equal(first?.amount, 4 * 119000);

    await receive(o, 6);
    const all = (await bills()).filter((b) => b.purchaseOrderId === o.id);
    assert.equal(all.length, 1, 'sigue siendo una sola factura');
    assert.equal(all[0]?.amount, 10 * 119000);
  });

  it('una entrada manual de stock que se asigna a un pedido abierto también crea la factura; lo que sobra no se cobra', async () => {
    const o = await order(3);
    await move(app, productId, 'IN', 8); // 3 fill the order, 5 are extra stock
    const bill = (await bills()).find((b) => b.purchaseOrderId === o.id);
    assert.equal(bill?.amount, 3 * 119000, 'solo lo que cubrió el pedido');
  });

  it('si la factura ya estaba hecha a mano para ese pedido, no se duplica', async () => {
    const o = await order(2);
    const manual = await app.request<PayableBody>('POST', '/payables', {
      kind: 'SUPPLIER_INVOICE',
      description: `pedido ${o.code} factura real`,
      supplierId: app.ids.supplier,
      purchaseOrderId: o.id,
      amount: 250000,
    });
    assert.equal(manual.status, 201, JSON.stringify(manual.body));
    await receive(o, 2);
    const mine = (await bills()).filter((b) => b.purchaseOrderId === o.id);
    assert.deepEqual(
      mine.map((b) => b.amount),
      [250000],
      'queda solo la de ella, con su valor',
    );
  });

  it('el valor se corrige con la factura real y se puede pagar; un pedido sin recibir nada no deja factura', async () => {
    const o = await order(1);
    await receive(o, 1);
    const bill = (await bills()).find((b) => b.purchaseOrderId === o.id);
    const edited = await app.request<PayableBody>('PATCH', `/payables/${bill?.id}`, { amount: 130000 });
    assert.equal(edited.body.amount, 130000);

    const cancelled = await order(2);
    assert.equal((await app.request('POST', `/purchase-orders/${cancelled.id}/cancel`, {})).status, 200);
    assert.equal((await bills()).filter((b) => b.purchaseOrderId === cancelled.id).length, 0);
  });

  it('un ajuste de entrada (como el que hace anular una venta) solo suma stock: no se asigna al pedido ni crea factura (M-13)', async () => {
    const o = await order(2);
    assert.equal((await move(app, productId, 'ADJUST_IN', 5)).status, 201);
    const read = await app.request<{ status: string; lines: Array<{ quantityReceived: number }> }>('GET', `/purchase-orders/${o.id}`);
    assert.deepEqual({ status: read.body.status, received: read.body.lines[0]?.quantityReceived }, { status: 'ORDERED', received: 0 });
    assert.equal((await bills()).filter((b) => b.purchaseOrderId === o.id).length, 0);
    assert.equal((await app.request('POST', `/purchase-orders/${o.id}/cancel`, {})).status, 200);
  });
});
