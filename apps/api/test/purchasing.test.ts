import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createProduct, getProduct, move, tick, type ProductBody } from './helpers/factories';
import { startTestApp, type TestApp } from './helpers/test-app';

interface OrderBody {
  id: string;
  code: string;
  status: string;
  supplier: { name: string; email: string | null };
  lines: Array<{ id: string; productId: string; quantityOrdered: number; quantityReceived: number; pending: number; isClosed: boolean }>;
}

interface Suggestions {
  groups: Array<{ items: Array<{ productId: string; suggestedQuantity: number; covered: boolean }> }>;
}

describe('pedidos a proveedores', () => {
  let app: TestApp;
  before(async () => {
    app = await startTestApp();
  });
  after(async () => {
    await app.close();
  });

  /** A product with no stock, minimum 1 and target 2, from the given supplier. */
  const lowProduct = (supplierId = app.ids.supplier, overrides: Record<string, unknown> = {}) =>
    createProduct(app, { supplierId, stockMin: 1, targetStock: 2, initialStock: 0, ...overrides });

  const createOrder = async (supplierId: string, lines: Array<{ productId: string; quantity: number }>): Promise<OrderBody> => {
    const res = await app.request<OrderBody>('POST', '/purchase-orders', { supplierId, lines });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return res.body;
  };

  const receive = (order: OrderBody, body: unknown) => app.request<OrderBody>('POST', `/purchase-orders/${order.id}/receive`, body);
  const lineOf = (order: OrderBody, product: ProductBody) => order.lines.find((l) => l.productId === product.id)!;
  const suggested = async () => {
    const res = await app.request<Suggestions>('GET', '/replenishment/suggestions?includeShortfall=false');
    return res.body.groups.flatMap((g) => g.items);
  };

  describe('por pedir', () => {
    it('un producto agotado se sugiere con lo que falta para llegar al objetivo', async () => {
      const product = await lowProduct();
      const item = (await suggested()).find((i) => i.productId === product.id);
      assert.equal(item?.suggestedQuantity, 2);
      assert.equal(item?.covered, false);
    });

    it('al hacer el pedido, el producto queda «pedido» y deja de estar por pedir', async () => {
      const product = await lowProduct();
      await createOrder(app.ids.supplier, [{ productId: product.id, quantity: 2 }]);
      assert.equal((await getProduct(app, product.id)).onOrder, 2);
      const item = (await suggested()).find((i) => i.productId === product.id);
      assert.equal(item?.covered, true);
    });

    it('al cancelar el pedido, el producto vuelve a estar por pedir y el stock no cambia', async () => {
      const product = await lowProduct();
      const order = await createOrder(app.ids.supplier, [{ productId: product.id, quantity: 2 }]);
      const cancelled = await app.request<OrderBody>('POST', `/purchase-orders/${order.id}/cancel`, {});
      assert.equal(cancelled.body.status, 'CANCELLED');
      const after = await getProduct(app, product.id);
      assert.equal(after.onOrder, 0);
      assert.equal(after.stockOnHand, 0);
      assert.equal((await suggested()).find((i) => i.productId === product.id)?.covered, false);
    });

    it('un pedido cancelado no se puede cancelar ni recibir de nuevo', async () => {
      const product = await lowProduct();
      const order = await createOrder(app.ids.supplier, [{ productId: product.id, quantity: 1 }]);
      await app.request('POST', `/purchase-orders/${order.id}/cancel`, {});
      assert.equal((await app.request('POST', `/purchase-orders/${order.id}/cancel`, {})).status, 422);
      assert.equal((await receive(order, { lines: [{ lineId: order.lines[0]!.id, quantity: 1 }] })).status, 422);
    });
  });

  describe('por pedir: ventas recientes vs. agotados de antes (decisión del usuario 2026-12-01)', () => {
    interface DemandItem {
      productId: string;
      recentDemand: boolean;
      lastConsumedAt: string | null;
    }
    const demandOf = async (productId: string) => {
      const res = await app.request<{ groups: Array<{ items: DemandItem[] }> }>('GET', '/replenishment/suggestions?includeShortfall=false');
      return res.body.groups.flatMap((g) => g.items).find((i) => i.productId === productId);
    };
    const sellAll = async (product: ProductBody, quantity: number) => {
      const cash = (await app.prisma.paymentAccount.findFirstOrThrow({ where: { name: 'Efectivo' } })).id;
      const res = await app.request<{ id: string }>('POST', '/sales', {
        lines: [{ type: 'PRODUCT', productId: product.id, quantity, unitPrice: product.salePrice }],
        payments: [{ accountId: cash, amount: product.salePrice * quantity }],
      });
      assert.equal(res.status, 201, JSON.stringify(res.body));
      return res.body.id;
    };

    it('un agotado de la carga inicial, sin ventas, va a «de antes» (sin marcar)', async () => {
      const product = await lowProduct();
      const item = await demandOf(product.id);
      assert.deepEqual({ recent: item?.recentDemand, last: item?.lastConsumedAt }, { recent: false, last: null });
    });

    it('lo que se acabó por una venta de la app va a «ventas recientes» (marcado)', async () => {
      const product = await createProduct(app, { supplierId: app.ids.supplier, stockMin: 1, targetStock: 2, initialStock: 1 });
      await sellAll(product, 1);
      const item = await demandOf(product.id);
      assert.equal(item?.recentDemand, true);
      assert.ok(item?.lastConsumedAt);
    });

    it('una salida manual (uso en el taller, garantía) también cuenta como consumo reciente', async () => {
      const product = await createProduct(app, { supplierId: app.ids.supplier, stockMin: 1, targetStock: 2, initialStock: 1 });
      assert.equal((await move(app, product.id, 'OUT', 1)).status, 201);
      assert.equal((await demandOf(product.id))?.recentDemand, true);
    });

    it('una venta anulada no cuenta (esa mercancía volvió)', async () => {
      const product = await createProduct(app, { supplierId: app.ids.supplier, stockMin: 3, targetStock: 3, initialStock: 1 });
      const saleId = await sellAll(product, 1);
      assert.equal((await app.request('POST', `/sales/${saleId}/void`, { reason: 'error de digitación' })).status, 200);
      const item = await demandOf(product.id); // sigue con stock bajo (1 de mínimo 3)
      assert.deepEqual({ recent: item?.recentDemand, last: item?.lastConsumedAt }, { recent: false, last: null });
    });

    it('una venta de hace más de 60 días ya no cuenta como reciente', async () => {
      const product = await lowProduct();
      const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000);
      // Una entrada y una venta viejas escritas directo en el kardex (el stock sigue cuadrando: +1 −1 = 0).
      const base = { productId: product.id, quantity: 1, reason: 'antigua', userId: app.ids.adminId };
      await app.prisma.stockMovement.create({ data: { ...base, type: 'IN', signedDelta: 1, stockBefore: 0, stockAfter: 1, createdAt: daysAgo(70) } });
      await app.prisma.stockMovement.create({ data: { ...base, type: 'OUT', signedDelta: -1, stockBefore: 1, stockAfter: 0, createdAt: daysAgo(61) } });
      assert.equal((await demandOf(product.id))?.recentDemand, false);
    });
  });

  describe('crear', () => {
    it('lleva el código PED-… y los datos de contacto del proveedor', async () => {
      const product = await lowProduct();
      const order = await createOrder(app.ids.supplier, [{ productId: product.id, quantity: 1 }]);
      assert.match(order.code, /^PED-\d{6}$/);
      assert.equal(order.supplier.email, 'ventas@abin.com');
    });

    it('rechaza productos repetidos, cantidades inválidas y pedidos vacíos', async () => {
      const product = await lowProduct();
      const line = { productId: product.id, quantity: 1 };
      assert.equal((await app.request('POST', '/purchase-orders', { supplierId: app.ids.supplier, lines: [line, line] })).status, 400);
      assert.equal((await app.request('POST', '/purchase-orders', { supplierId: app.ids.supplier, lines: [{ ...line, quantity: 0 }] })).status, 400);
      assert.equal((await app.request('POST', '/purchase-orders', { supplierId: app.ids.supplier, lines: [] })).status, 400);
    });
  });

  describe('recibir', () => {
    it('una recepción parcial deja el pedido en «parcial» y suma al stock', async () => {
      const product = await lowProduct();
      const order = await createOrder(app.ids.supplier, [{ productId: product.id, quantity: 4 }]);
      const res = await receive(order, { lines: [{ lineId: order.lines[0]!.id, quantity: 1 }] });
      assert.equal(res.body.status, 'PARTIAL');
      assert.equal(lineOf(res.body, product).pending, 3);
      assert.equal((await getProduct(app, product.id)).stockOnHand, 1);
    });

    it('completar el pedido lo deja «recibido»', async () => {
      const product = await lowProduct();
      const order = await createOrder(app.ids.supplier, [{ productId: product.id, quantity: 2 }]);
      const res = await receive(order, { lines: [{ lineId: order.lines[0]!.id, quantity: 2 }] });
      assert.equal(res.body.status, 'RECEIVED');
      assert.equal((await getProduct(app, product.id)).stockOnHand, 2);
    });

    it('lo que llega de más solo suma al stock (el pedido no se pasa de lo pedido)', async () => {
      const product = await lowProduct();
      const order = await createOrder(app.ids.supplier, [{ productId: product.id, quantity: 2 }]);
      const res = await receive(order, { lines: [{ lineId: order.lines[0]!.id, quantity: 5 }] });
      assert.equal(res.body.status, 'RECEIVED');
      assert.equal(lineOf(res.body, product).quantityReceived, 2);
      assert.equal((await getProduct(app, product.id)).stockOnHand, 5);
    });

    it('«no enviarán el resto» cierra la línea y el pedido queda recibido con lo que llegó', async () => {
      const product = await lowProduct();
      const order = await createOrder(app.ids.supplier, [{ productId: product.id, quantity: 4 }]);
      const res = await receive(order, { lines: [{ lineId: order.lines[0]!.id, quantity: 1, closeRest: true }] });
      assert.equal(res.body.status, 'RECEIVED');
      assert.equal(lineOf(res.body, product).isClosed, true);
      assert.equal(lineOf(res.body, product).pending, 0);
      const after = await getProduct(app, product.id);
      assert.equal(after.stockOnHand, 1);
      assert.equal(after.onOrder, 0);
    });

    it('un producto que no llegó se quita; si solo hay uno y no llegó nada, el pedido queda cancelado', async () => {
      const product = await lowProduct();
      const order = await createOrder(app.ids.supplier, [{ productId: product.id, quantity: 2 }]);
      const res = await receive(order, { lines: [{ lineId: order.lines[0]!.id, quantity: 0, closeRest: true }] });
      assert.equal(res.body.status, 'CANCELLED');
      assert.equal((await getProduct(app, product.id)).stockOnHand, 0);
    });

    it('si de dos productos uno no llegó y el otro sí, el pedido queda recibido (sin importar el orden de las líneas)', async () => {
      const a = await lowProduct();
      const b = await lowProduct();
      const order = await createOrder(app.ids.supplier, [
        { productId: a.id, quantity: 2 },
        { productId: b.id, quantity: 2 },
      ]);
      const res = await receive(order, {
        lines: [
          { lineId: lineOf(order, a).id, quantity: 0, closeRest: true },
          { lineId: lineOf(order, b).id, quantity: 2 },
        ],
      });
      assert.equal(res.body.status, 'RECEIVED');
      assert.equal((await getProduct(app, a.id)).stockOnHand, 0);
      assert.equal((await getProduct(app, b.id)).stockOnHand, 2);
    });

    it('un producto que llegó sin estar en el pedido se agrega ya recibido y suma stock', async () => {
      const ordered = await lowProduct();
      const extra = await lowProduct();
      const order = await createOrder(app.ids.supplier, [{ productId: ordered.id, quantity: 2 }]);
      // Se quita el pedido (no llegó) y a la vez llega otro producto: la línea nueva debe quedar asignada.
      const res = await receive(order, {
        lines: [{ lineId: order.lines[0]!.id, quantity: 0, closeRest: true }],
        extraLines: [{ productId: extra.id, quantity: 3 }],
      });
      assert.equal(res.status, 200);
      assert.equal(res.body.status, 'RECEIVED');
      const line = lineOf(res.body, extra);
      assert.deepEqual({ ordered: line.quantityOrdered, received: line.quantityReceived }, { ordered: 3, received: 3 });
      assert.equal((await getProduct(app, extra.id)).stockOnHand, 3);
    });

    it('no se puede agregar un producto que ya está en el pedido, ni uno desactivado', async () => {
      const ordered = await lowProduct();
      const off = await lowProduct();
      await app.request('PATCH', `/products/${off.id}`, { isActive: false });
      const order = await createOrder(app.ids.supplier, [{ productId: ordered.id, quantity: 2 }]);
      assert.equal((await receive(order, { extraLines: [{ productId: ordered.id, quantity: 1 }] })).status, 422);
      assert.equal((await receive(order, { extraLines: [{ productId: off.id, quantity: 1 }] })).status, 422);
    });

    it('rechaza una recepción vacía y cantidades negativas', async () => {
      const product = await lowProduct();
      const order = await createOrder(app.ids.supplier, [{ productId: product.id, quantity: 2 }]);
      const lineId = order.lines[0]!.id;
      assert.equal((await receive(order, { lines: [{ lineId, quantity: 0 }] })).status, 400);
      assert.equal((await receive(order, { lines: [{ lineId, quantity: -1 }] })).status, 400);
      assert.equal((await receive(order, {})).status, 400);
    });

    it('no acepta una línea de otro pedido', async () => {
      const a = await lowProduct();
      const b = await lowProduct(app.ids.otherSupplier);
      const orderA = await createOrder(app.ids.supplier, [{ productId: a.id, quantity: 1 }]);
      const orderB = await createOrder(app.ids.otherSupplier, [{ productId: b.id, quantity: 1 }]);
      assert.equal((await receive(orderA, { lines: [{ lineId: orderB.lines[0]!.id, quantity: 1 }] })).status, 422);
    });
  });

  describe('entradas manuales y pedidos abiertos', () => {
    it('una entrada en el producto se asigna al pedido abierto', async () => {
      const product = await lowProduct();
      const order = await createOrder(app.ids.supplier, [{ productId: product.id, quantity: 3 }]);
      const res = await move(app, product.id, 'IN', 2);
      assert.equal(res.status, 201);
      assert.deepEqual(
        (res.body as { receivedAgainst: Array<{ quantity: number; status: string }> }).receivedAgainst.map((r) => [r.quantity, r.status]),
        [[2, 'PARTIAL']],
      );
      const detail = await app.request<OrderBody>('GET', `/purchase-orders/${order.id}`);
      assert.equal(detail.body.status, 'PARTIAL');
    });

    it('con dos pedidos abiertos del mismo producto, el más antiguo se completa primero', async () => {
      const product = await lowProduct();
      const first = await createOrder(app.ids.supplier, [{ productId: product.id, quantity: 2 }]);
      await tick(10);
      const second = await createOrder(app.ids.supplier, [{ productId: product.id, quantity: 2 }]);
      await move(app, product.id, 'IN', 3);
      assert.equal((await app.request<OrderBody>('GET', `/purchase-orders/${first.id}`)).body.status, 'RECEIVED');
      assert.equal((await app.request<OrderBody>('GET', `/purchase-orders/${second.id}`)).body.status, 'PARTIAL');
    });

    it('una salida no toca los pedidos', async () => {
      const product = await lowProduct(app.ids.supplier, { initialStock: 5 });
      const order = await createOrder(app.ids.supplier, [{ productId: product.id, quantity: 1 }]);
      await move(app, product.id, 'OUT', 2);
      assert.equal((await app.request<OrderBody>('GET', `/purchase-orders/${order.id}`)).body.status, 'ORDERED');
    });
  });

  it('el listado muestra solo los abiertos cuando se pide', async () => {
    const product = await lowProduct();
    const open = await createOrder(app.ids.supplier, [{ productId: product.id, quantity: 1 }]);
    const closed = await app.request<{ items: Array<{ id: string }> }>('GET', '/purchase-orders?open=true&pageSize=100');
    assert.ok(closed.body.items.some((o) => o.id === open.id));
    await app.request('POST', `/purchase-orders/${open.id}/cancel`, {});
    const after = await app.request<{ items: Array<{ id: string }> }>('GET', '/purchase-orders?open=true&pageSize=100');
    assert.ok(!after.body.items.some((o) => o.id === open.id));
  });
});
