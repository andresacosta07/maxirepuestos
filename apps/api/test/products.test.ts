import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createProduct, getProduct } from './helpers/factories';
import { startTestApp, type TestApp } from './helpers/test-app';

interface ProductPage {
  items: Array<{ id: string; sku: string }>;
  total: number;
}

describe('productos', () => {
  let app: TestApp;
  before(async () => {
    app = await startTestApp();
  });
  after(async () => {
    await app.close();
  });

  it('el SKU es automático por categoría y la referencia y la aplicación se guardan en mayúsculas', async () => {
    const first = await createProduct(app, { manufacturerRef: 'cv19-5887', applicationText: 'chevrolet spark gt ñu' });
    const second = await createProduct(app);
    assert.equal(first.sku, 'FIL-000001');
    assert.equal(second.sku, 'FIL-000002');
    assert.equal(first.manufacturerRef, 'CV19-5887');
    assert.equal(first.applicationText, 'CHEVROLET SPARK GT ÑU');
  });

  describe('precio', () => {
    it('costo 100.000: neto, con IVA 19 % y utilidad 45 % redondeada al 1.000', async () => {
      const product = await createProduct(app, { costGross: 100000 });
      assert.equal(product.costNet, 100000);
      assert.equal(product.costWithIva, 119000);
      assert.equal(product.salePrice, 173000); // 119.000 × 1,45 = 172.550 → 173.000
    });

    it('el descuento del proveedor se aplica al costo bruto', async () => {
      await app.prisma.pricingRule.create({ data: { supplierId: app.ids.supplier, discountPct: 0.2 } });
      const product = await createProduct(app, { supplierId: app.ids.supplier, costGross: 100000 });
      assert.equal(product.costNet, 80000);
      assert.equal(product.costWithIva, 95200);
      assert.equal(product.salePrice, 138000); // 95.200 × 1,45 = 138.040 → 138.000
    });

    it('la utilidad propia del producto manda sobre la de la categoría y la general', async () => {
      const product = await createProduct(app, { costGross: 100000, marginPct: 0.3 });
      assert.equal(product.salePrice, 155000); // 119.000 × 1,30 = 154.700 → 155.000
    });

    it('la utilidad de la categoría manda sobre la general', async () => {
      await app.prisma.pricingRule.create({ data: { categoryId: app.ids.amortiguador, marginPct: 0.2 } });
      const product = await createProduct(app, { categoryId: app.ids.amortiguador, positionId: app.ids.position, costGross: 100000 });
      assert.equal(product.salePrice, 143000); // 119.000 × 1,20 = 142.800 → 143.000
    });

    it('sin costo bruto no se puede calcular el precio: se rechaza con un mensaje claro', async () => {
      const res = await app.request('POST', '/products', {
        categoryId: app.ids.filtro,
        brandId: app.ids.brand,
        manufacturerRef: 'sin-costo',
        applicationText: 'x',
      });
      assert.equal(res.status, 422);
      assert.match(JSON.stringify(res.body), /precio bruto/);
    });
  });

  describe('posición y lado según la categoría', () => {
    const base = () => ({ brandId: app.ids.brand, applicationText: 'toyota vigo', costGross: 50000 });

    it('PUNTAS exige posición y lado', async () => {
      const none = await app.request('POST', '/products', { ...base(), categoryId: app.ids.punta, manufacturerRef: 'p-1' });
      assert.equal(none.status, 422);
      assert.match(JSON.stringify(none.body), /la posición y el lado/);

      const onlyPosition = await app.request('POST', '/products', {
        ...base(),
        categoryId: app.ids.punta,
        manufacturerRef: 'p-2',
        positionId: app.ids.position,
      });
      assert.equal(onlyPosition.status, 422);
      assert.match(JSON.stringify(onlyPosition.body), /el lado/);

      const both = await app.request('POST', '/products', {
        ...base(),
        categoryId: app.ids.punta,
        manufacturerRef: 'p-3',
        positionId: app.ids.position,
        sideId: app.ids.side,
      });
      assert.equal(both.status, 201);
    });

    it('AMORTIGUADORES exige solo la posición', async () => {
      const none = await app.request('POST', '/products', { ...base(), categoryId: app.ids.amortiguador, manufacturerRef: 'a-1' });
      assert.equal(none.status, 422);
      const ok = await app.request('POST', '/products', { ...base(), categoryId: app.ids.amortiguador, manufacturerRef: 'a-2', positionId: app.ids.position });
      assert.equal(ok.status, 201);
    });

    it('FILTROS no exige ninguno', async () => {
      const ok = await app.request('POST', '/products', { ...base(), categoryId: app.ids.filtro, manufacturerRef: 'f-1' });
      assert.equal(ok.status, 201);
    });

    it('al editar no se puede quitar la posición que la categoría exige', async () => {
      const punta = await createProduct(app, { categoryId: app.ids.punta, positionId: app.ids.position, sideId: app.ids.side });
      const res = await app.request('PATCH', `/products/${punta.id}`, { positionId: null });
      assert.equal(res.status, 422);
      assert.equal((await getProduct(app, punta.id)).position?.name, 'DELANTERA');
    });

    it('un producto viejo sin posición se puede seguir editando (solo se exige si se toca el campo)', async () => {
      const punta = await createProduct(app, { categoryId: app.ids.punta, positionId: app.ids.position, sideId: app.ids.side });
      await app.prisma.product.update({ where: { id: punta.id }, data: { positionId: null, sideId: null } });
      const res = await app.request('PATCH', `/products/${punta.id}`, { costGross: 70000 });
      assert.equal(res.status, 200);
    });

    it('cambiar lo que exige la categoría solo afecta a los productos nuevos', async () => {
      const existing = await createProduct(app);
      await app.request('PATCH', `/catalogs/categories/${app.ids.filtro}`, { requiresPosition: true });
      assert.equal((await app.request('POST', '/products', { ...base(), categoryId: app.ids.filtro, manufacturerRef: 'f-2' })).status, 422);
      assert.equal((await app.request('PATCH', `/products/${existing.id}`, { stockMin: 2, targetStock: 3 })).status, 200);
      await app.request('PATCH', `/catalogs/categories/${app.ids.filtro}`, { requiresPosition: false });
    });
  });

  describe('identidad del producto (categoría + marca + referencia + proveedor)', () => {
    it('la misma referencia con el mismo proveedor es duplicado', async () => {
      await createProduct(app, { manufacturerRef: 'dup-1', supplierId: app.ids.supplier });
      const res = await app.request('POST', '/products', {
        categoryId: app.ids.filtro,
        brandId: app.ids.brand,
        manufacturerRef: 'DUP-1',
        applicationText: 'x',
        supplierId: app.ids.supplier,
        costGross: 1000,
      });
      assert.equal(res.status, 409);
    });

    it('la misma referencia con OTRO proveedor es otro producto', async () => {
      const a = await createProduct(app, { manufacturerRef: 'dup-2', supplierId: app.ids.supplier });
      const b = await createProduct(app, { manufacturerRef: 'dup-2', supplierId: app.ids.otherSupplier });
      assert.notEqual(a.id, b.id);
    });

    it('sin proveedor, el duplicado también se detecta (aunque la base trate NULL como distinto)', async () => {
      await createProduct(app, { manufacturerRef: 'dup-3' });
      const res = await app.request('POST', '/products', {
        categoryId: app.ids.filtro,
        brandId: app.ids.brand,
        manufacturerRef: 'dup-3',
        applicationText: 'x',
        costGross: 1000,
      });
      assert.equal(res.status, 409);
    });

    it('SIN proveedor no se puede repetir un repuesto que ya existe CON proveedor (regla del usuario 2026-11-29)', async () => {
      const withSupplier = await createProduct(app, { manufacturerRef: 'dup-4', supplierId: app.ids.supplier });
      const res = await app.request<{ message: string }>('POST', '/products', {
        categoryId: app.ids.filtro,
        brandId: app.ids.brand,
        manufacturerRef: 'dup-4',
        applicationText: 'x',
        costGross: 1000,
      });
      assert.equal(res.status, 409);
      assert.match(res.body.message, new RegExp(`ABIN \\(${withSupplier.sku}\\)`));
      // Tampoco se le puede quitar el proveedor a uno si otro tiene el mismo repuesto.
      const other = await createProduct(app, { manufacturerRef: 'dup-4', supplierId: app.ids.otherSupplier });
      assert.equal((await app.request('PATCH', `/products/${other.id}`, { supplierId: null })).status, 409);
    });

    it('un producto viejo sin proveedor se sigue pudiendo editar si no se toca su marca, referencia ni proveedor', async () => {
      const old = await createProduct(app, { manufacturerRef: 'dup-5' }); // primero sin proveedor (era válido)
      await createProduct(app, { manufacturerRef: 'dup-5', supplierId: app.ids.supplier }); // luego el mismo con proveedor
      assert.equal((await app.request('PATCH', `/products/${old.id}`, { costGross: 2000 })).status, 200);
    });
  });

  describe('listas y estados', () => {
    it('no se puede usar una marca desactivada', async () => {
      const brand = await app.request<{ id: string }>('POST', '/catalogs/brands', { name: 'bosch' });
      await app.request('PATCH', `/catalogs/brands/${brand.body.id}`, { isActive: false });
      const res = await app.request('POST', '/products', {
        categoryId: app.ids.filtro,
        brandId: brand.body.id,
        manufacturerRef: 'b-1',
        applicationText: 'x',
        costGross: 1000,
      });
      assert.equal(res.status, 422);
    });

    it('el stock mínimo no puede superar al objetivo', async () => {
      const res = await app.request('POST', '/products', {
        categoryId: app.ids.filtro,
        brandId: app.ids.brand,
        manufacturerRef: 'st-1',
        applicationText: 'x',
        costGross: 1000,
        stockMin: 5,
        targetStock: 2,
      });
      assert.equal(res.status, 422);
    });

    it('el estado del stock: agotado, stock bajo, faltan N y disponible', async () => {
      const product = await createProduct(app, { stockMin: 2, targetStock: 4, initialStock: 0 });
      assert.equal((await getProduct(app, product.id)).stockStatus, 'SOLD_OUT');
      await app.request('POST', '/stock-movements', { productId: product.id, type: 'IN', quantity: 1, reason: 'x' });
      assert.equal((await getProduct(app, product.id)).stockStatus, 'LOW'); // 1 < mínimo 2
      await app.request('POST', '/stock-movements', { productId: product.id, type: 'IN', quantity: 1, reason: 'x' });
      assert.equal((await getProduct(app, product.id)).stockStatus, 'SHORT'); // justo el mínimo ya no es bajo
      await app.request('POST', '/stock-movements', { productId: product.id, type: 'IN', quantity: 2, reason: 'x' });
      assert.equal((await getProduct(app, product.id)).stockStatus, 'OK');
    });

    it('separa los productos sin proveedor (informativos) de los que tienen proveedor', async () => {
      const without = await createProduct(app, { manufacturerRef: 'sinprov-1', initialStock: 0 });
      const withOne = await createProduct(app, { manufacturerRef: 'conprov-1', supplierId: app.ids.supplier, initialStock: 0 });
      const ids = async (query: string) =>
        (await app.request<ProductPage>('GET', `/products?pageSize=200&stockStatus=SOLD_OUT&${query}`)).body.items.map((p) => p.id);
      const noSupplier = await ids('hasSupplier=false');
      const supplied = await ids('hasSupplier=true');
      assert.ok(noSupplier.includes(without.id) && !noSupplier.includes(withOne.id));
      assert.ok(supplied.includes(withOne.id) && !supplied.includes(without.id));
    });

    it('desactivar un producto lo oculta de la lista, salvo que se pida verlo', async () => {
      const product = await createProduct(app, { manufacturerRef: 'oculto-1' });
      assert.equal((await app.request('PATCH', `/products/${product.id}`, { isActive: false })).status, 200);
      const hidden = await app.request<ProductPage>('GET', '/products?q=oculto-1');
      assert.equal(hidden.body.total, 0);
      const shown = await app.request<ProductPage>('GET', '/products?q=oculto-1&includeInactive=true');
      assert.equal(shown.body.total, 1);
    });

    it('la búsqueda ignora mayúsculas y tildes', async () => {
      await createProduct(app, { manufacturerRef: 'busca-1', applicationText: 'Camión Ñandú Rápido' });
      const res = await app.request<ProductPage>('GET', '/products?q=camion%20nandu');
      assert.equal(res.body.total, 1);
    });

    it('rechaza campos desconocidos y parámetros de orden no permitidos', async () => {
      const extra = await app.request('POST', '/products', {
        categoryId: app.ids.filtro,
        brandId: app.ids.brand,
        manufacturerRef: 'x-1',
        applicationText: 'x',
        hack: true,
      });
      assert.equal(extra.status, 400);
      const sort = await app.request('GET', '/products?sort=password');
      assert.equal(sort.status, 400);
    });
  });
});
