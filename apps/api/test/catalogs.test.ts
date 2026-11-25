import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createProduct } from './helpers/factories';
import { startTestApp, type TestApp } from './helpers/test-app';

interface Supplier {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  contactName: string | null;
  isActive: boolean;
}

describe('listas de Configuración', () => {
  let app: TestApp;
  before(async () => {
    app = await startTestApp();
  });
  after(async () => {
    await app.close();
  });

  describe('proveedores', () => {
    const valid = { name: 'nuevo sa', email: 'Ventas@Nuevo.com', phone: '300 123 4567', contactName: 'Ana Ruiz' };

    it('se crean con nombre, correo, teléfono y representante; el nombre en mayúsculas y el correo en minúsculas', async () => {
      const res = await app.request<Supplier>('POST', '/catalogs/suppliers', valid);
      assert.equal(res.status, 201);
      assert.equal(res.body.name, 'NUEVO SA');
      assert.equal(res.body.email, 'ventas@nuevo.com');
    });

    it('cada dato es obligatorio', async () => {
      for (const missing of ['name', 'email', 'phone', 'contactName'] as const) {
        const { [missing]: _removed, ...rest } = { ...valid, name: `prueba ${missing}` };
        const res = await app.request('POST', '/catalogs/suppliers', rest);
        assert.equal(res.status, 400, `debió rechazar la falta de ${missing}`);
      }
    });

    it('rechaza un correo o un teléfono inválidos', async () => {
      assert.equal((await app.request('POST', '/catalogs/suppliers', { ...valid, name: 'a1', email: 'sin-arroba' })).status, 400);
      assert.equal((await app.request('POST', '/catalogs/suppliers', { ...valid, name: 'a2', email: 'a@b' })).status, 400);
      assert.equal((await app.request('POST', '/catalogs/suppliers', { ...valid, name: 'a3', phone: '12ab' })).status, 400);
      assert.equal((await app.request('POST', '/catalogs/suppliers', { ...valid, name: 'a4', phone: '123' })).status, 400);
    });

    it('un nombre repetido (sin importar mayúsculas ni tildes) se rechaza', async () => {
      await app.request('POST', '/catalogs/suppliers', { ...valid, name: 'Muñoz Repuestos' });
      const res = await app.request('POST', '/catalogs/suppliers', { ...valid, name: 'MUNOZ repuestos' });
      assert.equal(res.status, 409);
    });

    it('se pueden editar los datos de contacto y desactivar', async () => {
      const created = await app.request<Supplier>('POST', '/catalogs/suppliers', { ...valid, name: 'editable' });
      const edited = await app.request<Supplier>('PATCH', `/catalogs/suppliers/${created.body.id}`, { contactName: 'Pedro', phone: '3109998888' });
      assert.equal(edited.status, 200);
      assert.equal(edited.body.contactName, 'Pedro');
      const off = await app.request<Supplier>('PATCH', `/catalogs/suppliers/${created.body.id}`, { isActive: false });
      assert.equal(off.body.isActive, false);
      assert.equal((await app.request('PATCH', `/catalogs/suppliers/${created.body.id}`, { email: 'malo' })).status, 400);
    });

    it('un proveedor antiguo sin datos de contacto se puede seguir desactivando', async () => {
      const old = await app.prisma.supplier.create({ data: { name: 'VIEJO', nameKey: 'viejo' } });
      const res = await app.request<Supplier>('PATCH', `/catalogs/suppliers/${old.id}`, { isActive: false });
      assert.equal(res.status, 200);
    });

    it('los campos de un proveedor no se aceptan en otras listas, ni al revés', async () => {
      const brand = await app.request<{ id: string }>('POST', '/catalogs/brands', { name: 'marca1' });
      assert.equal((await app.request('PATCH', `/catalogs/brands/${brand.body.id}`, { email: 'a@b.com' })).status, 400);
      assert.equal((await app.request('PATCH', `/catalogs/suppliers/${app.ids.supplier}`, { requiresSide: true })).status, 400);
    });
  });

  describe('categorías', () => {
    it('el nombre se guarda en mayúsculas y puede exigir posición y lado', async () => {
      const res = await app.request<{ id: string; name: string; requiresPosition: boolean; requiresSide: boolean }>('POST', '/catalogs/categories', {
        name: 'Bombas de agua',
        skuPrefix: 'bom',
        requiresSide: true,
      });
      assert.equal(res.status, 201);
      assert.equal(res.body.name, 'BOMBAS DE AGUA');
      assert.equal(res.body.requiresSide, true);
      assert.equal(res.body.requiresPosition, false);
    });

    it('el prefijo del SKU debe ser de 2 a 5 letras y no se repite', async () => {
      assert.equal((await app.request('POST', '/catalogs/categories', { name: 'x1', skuPrefix: 'A' })).status, 400);
      assert.equal((await app.request('POST', '/catalogs/categories', { name: 'x2', skuPrefix: 'AB1' })).status, 400);
      assert.equal((await app.request('POST', '/catalogs/categories', { name: 'otra', skuPrefix: 'PUN' })).status, 409);
    });

    it('renombrar la deja en mayúsculas y no cambia el SKU', async () => {
      const res = await app.request<{ name: string; skuPrefix: string }>('PATCH', `/catalogs/categories/${app.ids.filtro}`, { name: 'filtros varios' });
      assert.equal(res.body.name, 'FILTROS VARIOS');
      assert.equal(res.body.skuPrefix, 'FIL');
    });
  });

  describe('marcas, posiciones, lados y ubicaciones', () => {
    it('los nombres nuevos se guardan en mayúsculas', async () => {
      const brand = await app.request<{ name: string }>('POST', '/catalogs/brands', { name: 'Gabriel' });
      const position = await app.request<{ name: string }>('POST', '/catalogs/positions', { name: 'Central' });
      const side = await app.request<{ name: string }>('POST', '/catalogs/sides', { name: 'ambos' });
      const location = await app.request<{ code: string }>('POST', '/catalogs/locations', { code: 'pe4' });
      assert.deepEqual([brand.body.name, position.body.name, side.body.name, location.body.code], ['GABRIEL', 'CENTRAL', 'AMBOS', 'PE4']);
    });

    it('cada elemento informa cuántos productos lo usan', async () => {
      await createProduct(app, { brandId: app.ids.brand });
      const brands = await app.request<Array<{ id: string; productCount: number }>>('GET', '/catalogs/brands');
      assert.ok((brands.body.find((b) => b.id === app.ids.brand)?.productCount ?? 0) >= 1);
    });

    it('una ubicación desactivada no se puede elegir en productos nuevos, pero la conserva el producto que ya la usa', async () => {
      const used = await createProduct(app, { locationIds: [app.ids.location] });
      const off = await app.request<{ isActive: boolean }>('PATCH', `/catalogs/locations/${app.ids.location}`, { isActive: false });
      assert.equal(off.body.isActive, false);

      const blocked = await app.request('POST', '/products', {
        categoryId: app.ids.filtro,
        brandId: app.ids.brand,
        manufacturerRef: 'loc-1',
        applicationText: 'x',
        costGross: 1000,
        locationIds: [app.ids.location],
      });
      assert.equal(blocked.status, 422);

      // El producto que ya la tenía se sigue editando sin problema (y no pierde la ubicación).
      assert.equal((await app.request('PATCH', `/products/${used.id}`, { stockMin: 2, targetStock: 2 })).status, 200);
      const detail = await app.request<{ locations: Array<{ code: string }> }>('GET', `/products/${used.id}`);
      assert.deepEqual(
        detail.body.locations.map((l) => l.code),
        ['M8'],
      );
    });

    it('rechaza una lista que no existe', async () => {
      assert.equal((await app.request('GET', '/catalogs/colores')).status, 400);
    });
  });
});
