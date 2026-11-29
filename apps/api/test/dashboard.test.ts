import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { addDays, bogotaDay, type Dashboard } from '@maxi/shared';
import { createProduct, move, type ProductBody } from './helpers/factories';
import { startTestApp, type TestApp } from './helpers/test-app';

const TODAY = bogotaDay(new Date());

describe('tablero', () => {
  let app: TestApp;
  let a: ProductBody; // FILTROS, se vende mucho
  let b: ProductBody; // AMORTIGUADORES, se vende poco
  let c: ProductBody; // FILTROS, no se vende (mercancía quieta)
  let saleTotals = 0;

  before(async () => {
    app = await startTestApp();
    const cash = (await app.prisma.paymentAccount.findFirstOrThrow({ where: { name: 'Efectivo' } })).id;
    await app.request('POST', '/sales-config/mechanics', { name: 'Carlos' });
    a = await createProduct(app, { costGross: 100000 }); // costo con IVA 119.000
    b = await createProduct(app, { categoryId: app.ids.amortiguador, positionId: app.ids.position, costGross: 50000 }); // 59.500
    c = await createProduct(app, { costGross: 20000 }); // 23.800
    await move(app, a.id, 'IN', 10);
    await move(app, b.id, 'IN', 4);
    await move(app, c.id, 'IN', 3);

    const sell = async (lines: Array<Record<string, unknown>>, extra: Record<string, unknown> = {}) => {
      const total = lines.reduce((sum, l) => sum + Number(l.unitPrice) * Number(l.quantity ?? 1), 0);
      const res = await app.request<{ total: number }>('POST', '/sales', { lines, payments: [{ accountId: cash, amount: total }], ...extra });
      assert.equal(res.status, 201, JSON.stringify(res.body));
      saleTotals += res.body.total;
    };
    await sell([{ type: 'PRODUCT', productId: a.id, quantity: 3, unitPrice: a.salePrice }]);
    await sell([{ type: 'PRODUCT', productId: a.id, quantity: 1, unitPrice: a.salePrice }]);
    await sell(
      [
        { type: 'PRODUCT', productId: b.id, quantity: 2, unitPrice: b.salePrice },
        { type: 'LABOR', description: 'montaje', unitPrice: 60000 },
      ],
      {
        customerName: 'juan',
        customerPhone: '3001234567',
        vehiclePlate: 'ABC123',
        vehicleModel: 'spark',
      },
    );
  });
  after(async () => {
    await app.close();
  });

  const dashboard = async (query: string) => {
    const res = await app.request<Dashboard>('GET', `/dashboard?${query}`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return res.body;
  };

  it('valor de la mercancía: unidades × precio bruto, × costo con IVA y × precio de venta, por categoría', async () => {
    const { inventory } = await dashboard(`from=${TODAY}&to=${TODAY}`);
    const units = { a: 6, b: 2, c: 3 };
    assert.equal(inventory.units, 11);
    assert.equal(inventory.products, 3);
    assert.equal(inventory.grossValue, units.a * 100000 + units.b * 50000 + units.c * 20000);
    assert.equal(inventory.costValue, units.a * 119000 + units.b * 59500 + units.c * 23800);
    assert.equal(inventory.saleValue, units.a * a.salePrice + units.b * b.salePrice + units.c * c.salePrice);
    assert.equal(inventory.potentialProfit, inventory.saleValue - inventory.costValue);
    assert.deepEqual(
      inventory.byCategory.map((x) => [x.categoryName, x.units]),
      [
        ['FILTROS', 9],
        ['AMORTIGUADORES', 2],
      ],
    );
  });

  it('ventas del período, los más vendidos y cada categoría con su repuesto estrella', async () => {
    const d = await dashboard(`from=${TODAY}&to=${TODAY}`);
    assert.deepEqual(
      { revenue: d.sales.current.revenue, count: d.sales.current.salesCount, units: d.sales.current.unitsSold, labor: d.sales.current.labor },
      { revenue: saleTotals, count: 3, units: 6, labor: 60000 },
    );
    // Utilidad: repuestos sobre su costo + la mitad de la mano de obra del taller.
    assert.equal(d.sales.current.profit, 4 * (a.salePrice - 119000) + 2 * (b.salePrice - 59500) + 30000);
    assert.equal(d.sales.previous.revenue, 0, 'ayer no hubo ventas');
    assert.deepEqual(
      d.topProducts.map((p) => [p.product.id, p.units, p.stock]),
      [
        [a.id, 4, 6],
        [b.id, 2, 2],
      ],
    );
    assert.deepEqual(
      d.sales.byCategory.map((x) => [x.category.name, x.units, x.top.product.id]),
      [
        ['FILTROS', 4, a.id],
        ['AMORTIGUADORES', 2, b.id],
      ],
    );
    assert.equal(d.sales.series.length, 1);
    assert.equal(d.sales.series[0]?.revenue, saleTotals);
  });

  it('qué pedir según lo que se vende y la mercancía quieta', async () => {
    const d = await dashboard(`from=${TODAY}&to=${TODAY}&coverDays=15`);
    // A: 4 por día → para 15 días 60 − 6 en stock = 54. B: 2 por día → 30 − 2 = 28. Ambos alcanzan para 1 día: primero el que pide más.
    assert.deepEqual(
      d.restock.items.map((i) => [i.product.id, i.coverageDays, i.suggested]),
      [
        [a.id, 1, 54],
        [b.id, 1, 28],
      ],
    );
    assert.deepEqual(
      { count: d.idle.count, units: d.idle.units, capital: d.idle.capital, id: d.idle.items[0]?.product.id },
      { count: 1, units: 3, capital: 3 * 23800, id: c.id },
    );
  });

  it('con una categoría: solo sus repuestos (la mano de obra no se reparte por categoría)', async () => {
    const d = await dashboard(`from=${TODAY}&to=${TODAY}&categoryId=${app.ids.filtro}`);
    assert.equal(d.category?.name, 'FILTROS');
    assert.equal(d.inventory.units, 9);
    assert.deepEqual(
      { revenue: d.sales.current.revenue, labor: d.sales.current.labor, count: d.sales.current.salesCount },
      { revenue: 4 * a.salePrice, labor: 0, count: 2 },
    );
    assert.deepEqual(
      d.topProducts.map((p) => p.product.id),
      [a.id],
    );
  });

  it('el valor de un día pasado sale del kardex de ese día (ayer todavía no había llegado nada)', async () => {
    const yesterday = addDays(TODAY, -1);
    const d = await dashboard(`from=${yesterday}&to=${yesterday}`);
    assert.deepEqual({ units: d.inventory.units, sales: d.sales.current.salesCount }, { units: 0, sales: 0 });
  });

  it('filtros inválidos, fechas futuras, categoría inexistente y el vendedor no entra', async () => {
    assert.equal((await app.request('GET', `/dashboard?from=${TODAY}&to=${addDays(TODAY, -1)}`)).status, 400);
    assert.equal((await app.request('GET', `/dashboard?from=${TODAY}&to=${TODAY}&coverDays=1000`)).status, 400);
    assert.equal((await app.request('GET', `/dashboard?from=${TODAY}&to=${addDays(TODAY, 1)}`)).status, 422);
    assert.equal((await app.request('GET', `/dashboard?from=${TODAY}&to=${TODAY}&categoryId=no-existe`)).status, 404);
    assert.equal((await app.vendedor.request('GET', `/dashboard?from=${TODAY}&to=${TODAY}`)).status, 403);
  });
});
