import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createProduct, getProduct, move } from './helpers/factories';
import { startTestApp, type TestApp } from './helpers/test-app';

interface Preview {
  affectedCount: number;
  priceChangedCount: number;
  unaffectedCount: number;
  skippedCount: number;
  hash: string;
  sample: Array<{ sku: string; brand: string; ref: string; beforePrice: number; afterPrice: number }>;
}

interface Applied {
  productsRecalculated: number;
  pricesChanged: number;
}

describe('configuración de precios', () => {
  let app: TestApp;
  before(async () => {
    app = await startTestApp();
  });
  after(async () => {
    await app.close();
  });

  const preview = (change: unknown) => app.request<Preview>('POST', '/pricing/rules/preview', change);
  const apply = (change: Record<string, unknown>, expectedHash: string) => app.request<Applied>('POST', '/pricing/rules/apply', { ...change, expectedHash });
  const generalMargin = (marginPct: number) => ({ type: 'GENERAL', changes: { marginPct } });

  it('la vista previa muestra qué cambiaría sin guardar nada', async () => {
    const product = await createProduct(app, { costGross: 100000 });
    const res = await preview(generalMargin(0.5));
    assert.equal(res.status, 200);
    assert.equal(res.body.priceChangedCount, 1);
    assert.deepEqual({ before: res.body.sample[0]?.beforePrice, after: res.body.sample[0]?.afterPrice }, { before: 173000, after: 179000 }); // 119.000 × 1,5 = 178.500
    assert.equal(res.body.sample[0]?.ref, product.manufacturerRef);
    assert.equal((await getProduct(app, product.id)).salePrice, 173000, 'la vista previa no debe cambiar precios');
  });

  it('aplicar con el hash de la vista previa recalcula y deja historial de precios', async () => {
    const product = await createProduct(app, { costGross: 200000 });
    const change = generalMargin(0.6);
    const view = await preview(change);
    const done = await apply(change, view.body.hash);
    assert.equal(done.status, 200);
    assert.ok(done.body.pricesChanged >= 1);
    assert.equal((await getProduct(app, product.id)).salePrice, 381000); // 238.000 × 1,6 = 380.800

    const history = await app.request<{ items: Array<{ productId: string; source: string }> }>('GET', `/products/${product.id}/price-history`);
    assert.ok(history.body.items.some((h) => h.source === 'RULE_CHANGE'));
  });

  it('un hash equivocado o viejo se rechaza (409) y no cambia nada', async () => {
    const product = await createProduct(app, { costGross: 100000 });
    const before = (await getProduct(app, product.id)).salePrice;
    const change = generalMargin(0.7);
    const view = await preview(change);

    assert.equal((await apply(change, 'a'.repeat(64))).status, 409);

    // Los datos cambian después de la vista previa: el hash deja de servir.
    await createProduct(app, { costGross: 555000 });
    assert.equal((await apply(change, view.body.hash)).status, 409);
    assert.equal((await getProduct(app, product.id)).salePrice, before);
  });

  it('la utilidad de una categoría solo toca a los productos de esa categoría que no tienen utilidad propia', async () => {
    const own = await createProduct(app, { categoryId: app.ids.amortiguador, positionId: app.ids.position, costGross: 100000, marginPct: 0.3 });
    const followsCategory = await createProduct(app, { categoryId: app.ids.amortiguador, positionId: app.ids.position, costGross: 100000 });
    const otherCategory = await createProduct(app, { costGross: 100000 });
    const ownBefore = (await getProduct(app, own.id)).salePrice;
    const otherBefore = (await getProduct(app, otherCategory.id)).salePrice;

    const change = { type: 'CATEGORY', id: app.ids.amortiguador, marginPct: 0.1 };
    const view = await preview(change);
    assert.equal((await apply(change, view.body.hash)).status, 200);

    assert.equal((await getProduct(app, followsCategory.id)).salePrice, 131000); // 119.000 × 1,10 = 130.900
    assert.equal((await getProduct(app, own.id)).salePrice, ownBefore);
    assert.equal((await getProduct(app, otherCategory.id)).salePrice, otherBefore);
  });

  it('el descuento de un proveedor solo afecta a los productos de ese proveedor', async () => {
    const withSupplier = await createProduct(app, { supplierId: app.ids.otherSupplier, costGross: 100000 });
    const without = await createProduct(app, { costGross: 100000 });
    const withoutBefore = (await getProduct(app, without.id)).salePrice;

    const change = { type: 'SUPPLIER', id: app.ids.otherSupplier, discountPct: 0.1 };
    const view = await preview(change);
    await apply(change, view.body.hash);

    const updated = await getProduct(app, withSupplier.id);
    assert.equal(updated.costNet, 90000);
    assert.equal((await getProduct(app, without.id)).salePrice, withoutBefore);
  });

  it('RECALCULATE corrige los precios guardados que quedaron desactualizados', async () => {
    const product = await createProduct(app, { costGross: 100000 });
    await app.prisma.product.update({ where: { id: product.id }, data: { salePrice: 1 } });
    const change = { type: 'RECALCULATE' };
    const view = await preview(change);
    assert.ok(view.body.priceChangedCount >= 1);
    await apply(change, view.body.hash);
    assert.notEqual((await getProduct(app, product.id)).salePrice, 1);
  });

  it('valida los valores: la utilidad máxima, el IVA entre 0 y 100 % y los campos desconocidos', async () => {
    assert.equal((await preview(generalMargin(11))).status, 400);
    assert.equal((await preview({ type: 'GENERAL', changes: { ivaPct: 1.5 } })).status, 400);
    assert.equal((await preview({ type: 'GENERAL', changes: { ivaPct: 0 } })).status, 200);
    assert.equal((await preview({ type: 'GENERAL', changes: {}, hack: 1 })).status, 400);
    assert.equal((await preview({ type: 'INVENTADO' })).status, 400);
  });

  describe('«Usar configuración global» en masa', () => {
    it('los productos con utilidad propia pasan a seguir la configuración', async () => {
      const own = await createProduct(app, { costGross: 100000, marginPct: 0.3 });
      assert.equal((await getProduct(app, own.id)).salePrice, 155000);

      const body = { filter: { ownPricing: true }, marginPct: null };
      const view = await app.request<{ hash: string; priceChangedCount: number }>('POST', '/products/bulk-pricing/preview', body);
      assert.equal(view.status, 200);
      assert.ok(view.body.priceChangedCount >= 1);
      const done = await app.request('POST', '/products/bulk-pricing/apply', { ...body, expectedHash: view.body.hash });
      assert.equal(done.status, 200);

      const after = await getProduct(app, own.id);
      assert.equal((after as unknown as { ownMarginPct: number | null }).ownMarginPct, null);
      assert.notEqual(after.salePrice, 155000);
    });
  });

  describe('stock mínimo en masa', () => {
    it('cambia el mínimo de los productos del filtro', async () => {
      const a = await createProduct(app, { categoryId: app.ids.amortiguador, positionId: app.ids.position });
      const body = { filter: { categoryId: app.ids.amortiguador }, stockMin: 2 };
      const view = await app.request<{ matchedCount: number }>('POST', '/products/bulk-stock-min/preview', body);
      assert.ok(view.body.matchedCount >= 1);
      assert.equal((await app.request('POST', '/products/bulk-stock-min', body)).status, 200);
      assert.equal(((await getProduct(app, a.id)) as unknown as { stockMin: number }).stockMin, 2);
    });

    it('si el mínimo nuevo supera el objetivo, el objetivo sube al mínimo (objetivo >= mínimo siempre) y queda en la auditoría', async () => {
      const low = await createProduct(app, { stockMin: 1, targetStock: 2 });
      const high = await createProduct(app, { stockMin: 1, targetStock: 9 });
      const body = { filter: { ids: [low.id, high.id] }, stockMin: 5 };

      const view = await app.request<{ matchedCount: number; targetRaisedCount: number }>('POST', '/products/bulk-stock-min/preview', body);
      assert.equal(view.body.matchedCount, 2);
      assert.equal(view.body.targetRaisedCount, 1);

      const done = await app.request<{ updatedCount: number; targetRaisedCount: number }>('POST', '/products/bulk-stock-min', body);
      assert.deepEqual(done.body, { updatedCount: 2, targetRaisedCount: 1 });
      const levels = async (id: string) => {
        const p = (await getProduct(app, id)) as unknown as { stockMin: number; targetStock: number };
        return { stockMin: p.stockMin, targetStock: p.targetStock };
      };
      assert.deepEqual(await levels(low.id), { stockMin: 5, targetStock: 5 });
      assert.deepEqual(await levels(high.id), { stockMin: 5, targetStock: 9 });
      const entry = await app.prisma.auditLog.findFirst({ where: { action: 'BULK_STOCK_MIN' }, orderBy: { createdAt: 'desc' } });
      assert.ok(entry?.changes?.includes('"targetRaised":1'));
    });

    it('cambia exactamente los productos que se filtraron aunque el filtro dependa del mínimo («stock bajo»)', async () => {
      const p = await createProduct(app, { stockMin: 1, targetStock: 3 });
      await move(app, p.id, 'IN', 1);
      // Con mínimo 1 y 1 en stock NO es «stock bajo»; el filtro por id lo incluye igual y queda con el mínimo nuevo.
      const done = await app.request<{ updatedCount: number }>('POST', '/products/bulk-stock-min', { filter: { ids: [p.id] }, stockMin: 2 });
      assert.equal(done.body.updatedCount, 1);
      assert.equal(((await getProduct(app, p.id)) as unknown as { stockStatus: string }).stockStatus, 'LOW');
    });

    it('rechaza un cambio sin filtro (nunca «todo» por accidente), pero acepta «con proveedor»', async () => {
      assert.equal((await app.request('POST', '/products/bulk-stock-min/preview', { filter: {}, stockMin: 2 })).status, 400);
      assert.equal((await app.request('POST', '/products/bulk-stock-min/preview', { filter: { hasSupplier: true }, stockMin: 2 })).status, 200);
    });
  });

  describe('auditoría', () => {
    it('cada cambio importante deja un registro de quién, qué y cuándo', async () => {
      const product = await createProduct(app);
      const entry = await app.prisma.auditLog.findFirst({ where: { entityId: product.id, action: 'CREATE' } });
      assert.ok(entry, 'falta el registro de auditoría de la creación');
      assert.ok(entry.userId);
    });

    it('el registro de auditoría no se puede modificar ni borrar', async () => {
      const entry = await app.prisma.auditLog.findFirstOrThrow();
      await assert.rejects(() => app.prisma.auditLog.update({ where: { id: entry.id }, data: { action: 'X' } }));
      await assert.rejects(() => app.prisma.auditLog.delete({ where: { id: entry.id } }));
    });

    it('el historial de precios tampoco se puede modificar', async () => {
      const entry = await app.prisma.priceHistory.findFirstOrThrow();
      await assert.rejects(() => app.prisma.priceHistory.update({ where: { id: entry.id }, data: { source: 'X' } }));
    });
  });
});
