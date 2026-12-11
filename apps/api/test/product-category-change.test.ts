import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createProduct, getProduct, move } from './helpers/factories';
import { startTestApp, type TestApp } from './helpers/test-app';

interface Detail {
  id: string;
  sku: string;
  salePrice: number;
  stockOnHand: number;
  category: { id: string; name: string };
}

interface ProductPage {
  items: Array<{ id: string }>;
  total: number;
}

/**
 * Cambiar la categoría de un producto (decisión del usuario 2026-12-11): recibe un SKU NUEVO con el consecutivo de la nueva
 * categoría, el anterior deja de usarse; se validan posición/lado de la nueva categoría, duplicados y se recalcula el precio.
 */
describe('cambiar la categoría de un producto', () => {
  let app: TestApp;
  before(async () => {
    app = await startTestApp();
    // Utilidad propia de AMORTIGUADORES (20 %) distinta de la general (45 %).
    await app.prisma.pricingRule.create({ data: { categoryId: app.ids.amortiguador, marginPct: 0.2 } });
  });
  after(async () => {
    await app.close();
  });

  const detail = async (id: string) => (await app.request<Detail>('GET', `/products/${id}`)).body;

  it('da un SKU nuevo de la categoría, recalcula el precio y conserva el stock y el historial', async () => {
    const product = await createProduct(app, { manufacturerRef: 'cambio-1', costGross: 100000, initialStock: 3 });
    assert.equal(product.sku, 'FIL-000001');
    assert.equal(product.salePrice, 173000); // utilidad general 45 %
    await move(app, product.id, 'OUT', 1);

    const res = await app.request<Detail>('PATCH', `/products/${product.id}`, { categoryId: app.ids.amortiguador, positionId: app.ids.position });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.sku, 'AMO-000001');
    assert.equal(res.body.category.name, 'AMORTIGUADORES');
    assert.equal(res.body.salePrice, 143000); // 119.000 × 1,20 = 142.800 → 143.000 (utilidad de la nueva categoría)
    assert.equal(res.body.stockOnHand, 2);

    // El SKU viejo ya no encuentra el producto; el nuevo sí.
    assert.equal((await app.request<ProductPage>('GET', '/products?q=FIL-000001')).body.total, 0);
    assert.equal((await app.request<ProductPage>('GET', '/products?q=AMO-000001')).body.total, 1);

    // Kardex intacto (inicial + salida), historial de precio y auditoría con el SKU anterior.
    assert.equal(await app.prisma.stockMovement.count({ where: { productId: product.id } }), 2);
    const history = await app.prisma.priceHistory.findMany({ where: { productId: product.id, source: 'DIRECT_EDIT' } });
    assert.equal(history.length, 1);
    const audit = await app.prisma.auditLog.findFirstOrThrow({ where: { entity: 'Product', entityId: product.id, action: 'UPDATE' } });
    assert.match(audit.changes ?? '', /FIL-000001/);
    assert.match(audit.changes ?? '', /AMO-000001/);

    // Volver a la categoría anterior da OTRO consecutivo: el SKU viejo nunca se reutiliza.
    const back = await app.request<Detail>('PATCH', `/products/${product.id}`, { categoryId: app.ids.filtro });
    assert.equal(back.status, 200);
    assert.equal(back.body.sku, 'FIL-000002');
    assert.equal((await createProduct(app)).sku, 'FIL-000003');
  });

  it('exige la posición y el lado que pide la nueva categoría', async () => {
    const product = await createProduct(app, { manufacturerRef: 'cambio-2' });
    const none = await app.request('PATCH', `/products/${product.id}`, { categoryId: app.ids.punta });
    assert.equal(none.status, 422);
    assert.match(JSON.stringify(none.body), /la posición y el lado/);
    const onlyPosition = await app.request('PATCH', `/products/${product.id}`, { categoryId: app.ids.punta, positionId: app.ids.position });
    assert.equal(onlyPosition.status, 422);

    // Nada cambió, ni se gastó un consecutivo de PUNTAS.
    const same = await detail(product.id);
    assert.equal(same.sku, product.sku);
    assert.equal(same.category.id, app.ids.filtro);

    const ok = await app.request<Detail>('PATCH', `/products/${product.id}`, {
      categoryId: app.ids.punta,
      positionId: app.ids.position,
      sideId: app.ids.side,
    });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.sku, 'PUN-000001');
  });

  it('rechaza el cambio si en la nueva categoría ya existe el mismo repuesto del mismo proveedor', async () => {
    await createProduct(app, { categoryId: app.ids.amortiguador, positionId: app.ids.position, manufacturerRef: 'cambio-3', supplierId: app.ids.supplier });
    const product = await createProduct(app, { manufacturerRef: 'cambio-3', supplierId: app.ids.supplier });
    const res = await app.request('PATCH', `/products/${product.id}`, { categoryId: app.ids.amortiguador, positionId: app.ids.position });
    assert.equal(res.status, 409);
    assert.equal((await getProduct(app, product.id)).sku, product.sku);
  });

  it('una utilidad propia se conserva al cambiar de categoría', async () => {
    const product = await createProduct(app, { manufacturerRef: 'cambio-4', costGross: 100000, marginPct: 0.3 });
    const res = await app.request<Detail>('PATCH', `/products/${product.id}`, { categoryId: app.ids.amortiguador, positionId: app.ids.position });
    assert.equal(res.status, 200);
    assert.equal(res.body.salePrice, product.salePrice); // 155.000 con su 30 % propio
  });

  it('no se puede pasar a una categoría desactivada', async () => {
    const category = await app.prisma.category.create({ data: { name: 'VIEJA', nameKey: 'vieja', skuPrefix: 'VIE', isActive: false } });
    const product = await createProduct(app, { manufacturerRef: 'cambio-5' });
    const res = await app.request('PATCH', `/products/${product.id}`, { categoryId: category.id });
    assert.equal(res.status, 422);
  });
});
