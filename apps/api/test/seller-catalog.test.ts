import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createProduct, move } from './helpers/factories';
import { startTestApp, type TestApp } from './helpers/test-app';

interface SellerProduct {
  id: string;
  sku: string;
  salePrice: number;
  stockOnHand: number;
  inStock: boolean;
  stockStatus: string;
  onOrder: number;
  position: { name: string } | null;
  side: { name: string } | null;
  locations: Array<{ code: string }>;
  supplier?: { name: string } | null;
}
interface SellerPage {
  items: SellerProduct[];
  total: number;
}

/** Whatever the salesperson receives must never contain these (cost, discount, VAT, profit, internal stock rules, orders). */
const CONFIDENTIAL = /cost|discount|descuento|iva|profit|margin|utilidad|stockMin|targetStock|openOrders|orderLines|ownMargin|pricingResolved|updatedAt/i;

describe('consulta de productos para el vendedor', () => {
  let app: TestApp;
  let productId: string;
  before(async () => {
    app = await startTestApp();
    await app.prisma.pricingRule.create({ data: { supplierId: app.ids.supplier, discountPct: 0.2 } });
    const product = await createProduct(app, {
      categoryId: app.ids.punta,
      positionId: app.ids.position,
      sideId: app.ids.side,
      supplierId: app.ids.supplier,
      costGross: 100000,
      locationIds: [app.ids.location],
      manufacturerRef: 'ref-vendedor',
    });
    productId = product.id;
    await move(app, productId, 'IN', 4);
  });
  after(async () => {
    await app.close();
  });

  it('el vendedor ve precio, stock, posición, lado y ubicación en la lista, pero no el proveedor', async () => {
    const res = await app.vendedor.request<SellerPage>('GET', '/catalog/products');
    assert.equal(res.status, 200);
    const item = res.body.items.find((p) => p.id === productId);
    assert.ok(item);
    assert.equal(item.salePrice, 138000);
    assert.equal(item.stockOnHand, 4);
    assert.equal(item.inStock, true);
    assert.ok(item.position && item.side);
    assert.equal(item.locations.length, 1);
    assert.ok(!('supplier' in item), 'el proveedor no va en la lista');
  });

  it('el detalle sí trae el proveedor (solo el nombre)', async () => {
    const res = await app.vendedor.request<SellerProduct>('GET', `/catalog/products/${productId}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.supplier?.name, 'ABIN');
  });

  it('no aparece ningún dato confidencial, ni en la lista ni en el detalle ni en los filtros', async () => {
    const list = JSON.stringify((await app.vendedor.request('GET', '/catalog/products')).body);
    const detail = JSON.stringify((await app.vendedor.request('GET', `/catalog/products/${productId}`)).body);
    const filters = JSON.stringify((await app.vendedor.request('GET', '/catalog/filters')).body);
    for (const body of [list, detail, filters]) assert.doesNotMatch(body, CONFIDENTIAL);
  });

  it('no deja filtrar ni ordenar por proveedor o costo (no se deduce el dato)', async () => {
    for (const query of ['supplierId=x', 'sort=supplier', 'sort=costGross', 'sort=profitPct', 'onOrder=true', 'includeInactive=true', 'status=SHORT']) {
      assert.equal((await app.vendedor.request('GET', `/catalog/products?${query}`)).status, 400, query);
    }
  });

  it('filtra por búsqueda, posición, lado y existencias', async () => {
    const empty = await createProduct(app, { manufacturerRef: 'sin-stock' });
    const byText = await app.vendedor.request<SellerPage>('GET', '/catalog/products?q=vendedor');
    assert.deepEqual(
      byText.body.items.map((p) => p.id),
      [productId],
    );
    const bySide = await app.vendedor.request<SellerPage>('GET', `/catalog/products?sideId=${app.ids.side}&positionId=${app.ids.position}`);
    assert.deepEqual(
      bySide.body.items.map((p) => p.id),
      [productId],
    );
    const inStock = await app.vendedor.request<SellerPage>('GET', '/catalog/products?inStock=true');
    assert.ok(inStock.body.items.every((p) => p.stockOnHand > 0));
    assert.ok(!inStock.body.items.some((p) => p.id === empty.id));
  });

  it('el vendedor ve agotados, stock bajo y pedidos en camino (para avisar al administrador), sin los números internos', async () => {
    const soldOut = await createProduct(app, { manufacturerRef: 'agotado-x' });
    const low = await createProduct(app, { manufacturerRef: 'bajo-x', stockMin: 2, targetStock: 2 });
    await move(app, low.id, 'IN', 1); // stock 1 < mínimo 2
    const ordered = await createProduct(app, { manufacturerRef: 'camino-x', supplierId: app.ids.supplier });
    const order = await app.request('POST', '/purchase-orders', { supplierId: app.ids.supplier, lines: [{ productId: ordered.id, quantity: 3 }] });
    assert.equal(order.status, 201);

    const ids = async (status: string) =>
      (await app.vendedor.request<SellerPage>('GET', `/catalog/products?status=${status}&pageSize=200`)).body.items.map((p) => p.id);
    assert.ok((await ids('SOLD_OUT')).includes(soldOut.id));
    assert.ok((await ids('LOW')).includes(low.id));
    assert.deepEqual(await ids('ON_ORDER'), [ordered.id]);

    const all = (await app.vendedor.request<SellerPage>('GET', '/catalog/products?pageSize=200')).body.items;
    const byId = (id: string) => all.find((p) => p.id === id);
    assert.deepEqual([byId(soldOut.id)?.stockStatus, byId(low.id)?.stockStatus, byId(productId)?.stockStatus], ['SOLD_OUT', 'LOW', 'OK']);
    assert.equal(byId(ordered.id)?.onOrder, 3);
    assert.equal(byId(productId)?.onOrder, 0);
  });

  it('un producto desactivado no aparece para el vendedor', async () => {
    const hidden = await createProduct(app, { manufacturerRef: 'oculto' });
    await app.request('PATCH', `/products/${hidden.id}`, { isActive: false });
    assert.equal((await app.vendedor.request('GET', `/catalog/products/${hidden.id}`)).status, 404);
    const list = await app.vendedor.request<SellerPage>('GET', '/catalog/products?pageSize=200');
    assert.ok(!list.body.items.some((p) => p.id === hidden.id));
  });

  it('sin sesión no entra, y el vendedor sigue sin poder usar el inventario completo', async () => {
    assert.equal((await app.newClient().request('GET', '/catalog/products')).status, 401);
    for (const path of ['/products', `/products/${productId}`, '/catalogs/suppliers', '/price-history', '/stock-movements']) {
      assert.equal((await app.vendedor.request('GET', path)).status, 403, path);
    }
  });

  it('el administrador también puede usar la consulta', async () => {
    assert.equal((await app.request('GET', '/catalog/products')).status, 200);
  });
});
