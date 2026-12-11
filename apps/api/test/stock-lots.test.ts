import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createProduct, getProduct, move } from './helpers/factories';
import { startTestApp, type TestApp } from './helpers/test-app';

interface OrderBody {
  id: string;
  lines: Array<{ id: string; productId: string }>;
}
interface SaleBody {
  id: string;
}
interface LotsBody {
  items: Array<{ costGross: number | null; costWithIva: number | null; quantityIn: number; quantityLeft: number; setsPrice: boolean; sellsNext: boolean }>;
}

/**
 * Lotes de mercancía (decisión del usuario 2026-12-11). Con la configuración de pruebas (sin descuento, IVA 19 %, utilidad 45 %,
 * redondeo al 1.000): bruto 100.000 → con IVA 119.000 → venta 173.000; bruto 120.000 → 142.800 → 207.000; bruto 90.000 → 107.100 →
 * 155.000; bruto 110.000 → 130.900 → 190.000.
 */
describe('lotes: costo real de cada llegada y precio de venta', () => {
  let app: TestApp;
  let cash: string;
  before(async () => {
    app = await startTestApp();
    cash = (await app.prisma.paymentAccount.findFirstOrThrow({ where: { name: 'Efectivo' } })).id;
  });
  after(async () => {
    await app.close();
  });

  const lotsOf = async (id: string) => (await app.request<LotsBody>('GET', `/products/${id}/lots`)).body.items;
  const sell = async (productId: string, quantity: number, unitPrice: number) => {
    const res = await app.request<SaleBody>('POST', '/sales', {
      lines: [{ type: 'PRODUCT', productId, quantity, unitPrice }],
      payments: [{ accountId: cash, amount: quantity * unitPrice }],
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return res.body;
  };
  const lineCost = async (saleId: string) => (await app.prisma.saleLine.findFirstOrThrow({ where: { saleId } })).unitCost;
  const historySources = async (productId: string) =>
    (await app.prisma.priceHistory.findMany({ where: { productId }, orderBy: { createdAt: 'asc' } })).map((h) => h.source);

  it('si el proveedor SUBE: al recibir, todo pasa al precio nuevo; la venta cuesta lo que realmente salió y la factura es la real', async () => {
    const product = await createProduct(app, { supplierId: app.ids.supplier, costGross: 100000 });
    await move(app, product.id, 'IN', 2); // 2 unidades viejas a 119.000
    const order = await app.request<OrderBody>('POST', '/purchase-orders', { supplierId: app.ids.supplier, lines: [{ productId: product.id, quantity: 4 }] });
    assert.equal(order.status, 201, JSON.stringify(order.body));

    const received = await app.request('POST', `/purchase-orders/${order.body.id}/receive`, {
      lines: [{ lineId: order.body.lines[0]?.id, quantity: 4, costGross: 120000 }],
    });
    assert.equal(received.status, 200, JSON.stringify(received.body));

    const after = await getProduct(app, product.id);
    assert.equal(after.salePrice, 207000);
    assert.equal(after.costWithIva, 142800);
    assert.deepEqual(await historySources(product.id), ['INITIAL', 'RECEIPT']);
    // La factura del pedido sale con el costo REAL que llegó: 4 × 142.800.
    const bill = await app.prisma.payable.findFirstOrThrow({ where: { purchaseOrderId: order.body.id } });
    assert.equal(bill.amount, 571200);

    // Se venden 3: 2 del lote viejo (119.000) y 1 del nuevo (142.800) → costo por unidad 126.933.
    const sale = await sell(product.id, 3, 207000);
    assert.equal(await lineCost(sale.id), 126933);
    const lots = await lotsOf(product.id);
    assert.deepEqual(
      lots.map((l) => [l.costGross, l.quantityLeft]),
      [
        [120000, 3],
        [100000, 0],
      ],
    );
    assert.equal(lots[0]?.setsPrice, true);
  });

  it('si el proveedor BAJA: se mantiene el precio hasta que se acaben las unidades caras; anular la venta las devuelve a su lote', async () => {
    const product = await createProduct(app, { costGross: 100000 });
    await move(app, product.id, 'IN', 2);
    const cheaper = await app.request('POST', '/stock-movements', { productId: product.id, type: 'IN', quantity: 3, reason: 'llegó', costGross: 90000 });
    assert.equal(cheaper.status, 201, JSON.stringify(cheaper.body));
    assert.equal((await getProduct(app, product.id)).salePrice, 173000); // sigue el precio de las unidades caras

    const sale = await sell(product.id, 2, 173000);
    assert.equal(await lineCost(sale.id), 119000); // salieron las 2 viejas
    assert.equal((await getProduct(app, product.id)).salePrice, 155000); // se acabaron: baja solo
    assert.deepEqual(await historySources(product.id), ['INITIAL', 'LOT_CHANGE']);

    const voided = await app.request('POST', `/sales/${sale.id}/void`, { reason: 'el cliente devolvió' });
    assert.equal(voided.status, 200, JSON.stringify(voided.body));
    const lots = await lotsOf(product.id);
    assert.deepEqual(
      lots.map((l) => [l.costGross, l.quantityLeft]),
      [
        [100000, 2],
        [90000, 3],
      ],
    );
    assert.equal((await getProduct(app, product.id)).salePrice, 173000); // volvieron las caras
  });

  it('si estaba AGOTADO, el precio nuevo aplica de una vez (aunque sea más barato)', async () => {
    const product = await createProduct(app, { costGross: 100000 });
    assert.equal((await getProduct(app, product.id)).stockOnHand, 0);
    await app.request('POST', '/stock-movements', { productId: product.id, type: 'IN', quantity: 2, reason: 'llegó', costGross: 90000 });
    assert.equal((await getProduct(app, product.id)).salePrice, 155000);
  });

  it('si el precio no cambió, no cambia nada y la entrada queda como otro lote', async () => {
    const product = await createProduct(app, { costGross: 100000 });
    await move(app, product.id, 'IN', 1);
    await app.request('POST', '/stock-movements', { productId: product.id, type: 'IN', quantity: 1, reason: 'llegó', costGross: 100000 });
    assert.equal((await getProduct(app, product.id)).salePrice, 173000);
    assert.deepEqual(await historySources(product.id), ['INITIAL']);
    assert.equal((await lotsOf(product.id)).length, 2);
  });

  it('corregir el precio bruto del producto a mano corrige el costo de lo que hay en stock', async () => {
    const product = await createProduct(app, { costGross: 100000 });
    await move(app, product.id, 'IN', 2);
    await app.request('POST', '/stock-movements', { productId: product.id, type: 'IN', quantity: 1, reason: 'llegó', costGross: 120000 });
    const res = await app.request('PATCH', `/products/${product.id}`, { costGross: 110000 });
    assert.equal(res.status, 200);
    const lots = await lotsOf(product.id);
    assert.ok(lots.every((l) => l.costGross === 110000 && l.costWithIva === 130900));
    assert.equal((await getProduct(app, product.id)).salePrice, 190000);
  });

  it('el precio bruto solo se acepta en una entrada', async () => {
    const product = await createProduct(app, { initialStock: 2 });
    const res = await app.request('POST', '/stock-movements', { productId: product.id, type: 'OUT', quantity: 1, reason: 'x', costGross: 1000 });
    assert.equal(res.status, 400);
  });

  it('en todos los productos, las unidades de los lotes suman el stock', async () => {
    const rows = await app.prisma.$queryRaw<Array<{ n: bigint | number }>>`
      SELECT COUNT(*) AS n FROM "Product" p
      WHERE p."stockOnHand" <> COALESCE((SELECT SUM(l."quantityLeft") FROM "StockLot" l WHERE l."productId" = p."id"), 0)`;
    assert.equal(Number(rows[0]?.n), 0);
  });
});
