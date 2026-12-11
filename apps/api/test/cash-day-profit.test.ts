import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { bogotaDay, dayUtility, type DayView, type MonthView } from '@maxi/shared';
import { createProduct, move } from './helpers/factories';
import { startTestApp, type TestApp } from './helpers/test-app';

/**
 * GANANCIA DEL DÍA EN EL CIERRE (2026-12-04, pedido del usuario para revisar el cierre): lo que ganó el día, separado en
 * repuestos del inventario, de segunda, comprados por fuera y mano de obra del taller, línea por línea, con la comisión de
 * Mercado Libre y los gastos. Es la MISMA cuenta del cierre de mes: la utilidad del mes es la suma de la de sus días.
 */

const TODAY = bogotaDay(new Date());
const customer = { customerName: 'juan', customerPhone: '3001234567', vehiclePlate: 'ABC123', vehicleModel: 'spark' };

describe('ganancia del día en el cierre de caja', () => {
  let app: TestApp;
  const id: Record<string, string> = {};
  const acc = (name: string) => id[name] as string;
  const day = async () => {
    const res = await app.request<DayView>('GET', `/cash/days/${TODAY}`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return res.body;
  };

  before(async () => {
    app = await startTestApp();
    for (const name of ['Efectivo', 'Cuenta Juan', 'Mercado Libre']) id[name] = (await app.prisma.paymentAccount.findFirstOrThrow({ where: { name } })).id;
    await app.request('POST', '/sales-config/mechanics', { name: 'Carlos' });
    const setup = await app.request('POST', '/cash/setup', {
      openingDate: TODAY,
      lunchAmount: 10000,
      balances: [{ accountId: acc('Efectivo'), amount: 1000000 }],
    });
    assert.equal(setup.status, 201, JSON.stringify(setup.body));

    const product = await createProduct(app, { costGross: 100000 }); // costo con IVA 119.000
    await move(app, product.id, 'IN', 5);
    const sell = async (body: Record<string, unknown>) => {
      const res = await app.request<{ id: string }>('POST', '/sales', body);
      assert.equal(res.status, 201, JSON.stringify(res.body));
      return res.body.id;
    };
    // Venta del taller con todo, a crédito (queda debiendo 100.001).
    await sell({
      ...customer,
      lines: [
        { type: 'PRODUCT', productId: product.id, quantity: 2, unitPrice: 150000 },
        { type: 'USED_PART', description: 'rótula usada', quantity: 1, unitPrice: 40000 },
        { type: 'OUTSIDE_PART', description: 'soporte motor', quantity: 1, unitCost: 100000, unitPrice: 120000, purchaseAccountId: acc('Efectivo') },
        { type: 'LABOR', description: 'mano de obra', unitPrice: 80001 },
      ],
      payments: [{ accountId: acc('Efectivo'), amount: 440000 }],
    });
    // Venta por Mercado Libre: se queda 28.000 de comisión.
    await sell({
      lines: [{ type: 'PRODUCT', productId: product.id, quantity: 1, unitPrice: 200000 }],
      channel: 'MERCADO_LIBRE',
      commission: 28000,
      payments: [{ accountId: acc('Mercado Libre'), amount: 200000 }],
    });
    // Una venta anulada no da ganancia.
    const voided = await sell({
      lines: [{ type: 'PRODUCT', productId: product.id, quantity: 1, unitPrice: 150000 }],
      payments: [{ accountId: acc('Cuenta Juan'), amount: 150000 }],
    });
    assert.equal((await app.request('POST', `/sales/${voided}/void`, { reason: 'el cliente se arrepintió' })).status, 200);
    // Un gasto del día.
    assert.equal((await app.request('POST', '/cash/entries', { type: 'EXPENSE', day: TODAY, amount: 2000, note: 'jabón' })).status, 201);
  });
  after(async () => {
    await app.close();
  });

  it('solo el administrador ve la ganancia (el vendedor no entra al cierre de caja)', async () => {
    assert.equal((await app.vendedor.request('GET', `/cash/days/${TODAY}`)).status, 403);
  });

  it('separa la ganancia por tipo, línea por línea, sin la venta anulada', async () => {
    const { profit } = await day();
    assert.equal(profit.salesCount, 2);
    assert.deepEqual(
      profit.lines.PRODUCT.map((l) => [l.quantity, l.sold, l.cost, l.profit, l.listPrice !== null]),
      [
        [2, 300000, 238000, 62000, true],
        [1, 200000, 119000, 81000, true],
      ],
    );
    assert.match(profit.lines.PRODUCT[0]?.name ?? '', /· CHEVROLET SPARK$/, 'el repuesto se nombra por su categoría y aplicación');
    assert.match(profit.lines.PRODUCT[0]?.detail ?? '', /^MONROE /);
    assert.deepEqual(
      profit.lines.USED_PART.map((l) => [l.name, l.sold, l.profit]),
      [['RÓTULA USADA', 40000, 40000]],
    );
    assert.deepEqual(
      profit.lines.OUTSIDE_PART.map((l) => [l.sold, l.cost, l.profit, l.detail]),
      [[120000, 100000, 20000, 'Comprado con Efectivo']],
    );
    // La mitad del mecánico se descuenta; el peso impar queda en el taller.
    assert.deepEqual(
      profit.lines.LABOR.map((l) => [l.sold, l.cost, l.profit, l.detail]),
      [[80001, 40000, 40001, 'Mecánico: Carlos']],
    );
    assert.deepEqual(
      profit.commissions.map((c) => [c.total, c.amount]),
      [[200000, 28000]],
    );
    // La venta a crédito cuenta su ganancia el día de la venta y queda marcada.
    assert.deepEqual(
      profit.lines.PRODUCT.map((l) => l.onCredit),
      [true, false],
    );
    assert.deepEqual(profit.totals, {
      productsProfit: 143000,
      usedParts: 40000,
      outsideParts: 20000,
      laborShop: 40001,
      commission: 28000,
      gross: 243001,
      real: 215001,
    });
  });

  it('con el día abierto los gastos son los registrados; al cerrar suman el almuerzo y el descuadre', async () => {
    const open = await day();
    assert.deepEqual(open.profit.expenses, { expensesMisc: 2000, expensesLunch: 0, expensesFees: 0, expensesBills: 0, expensesFreight: 0, discrepancy: 0 });

    // Se cuenta lo esperado, salvo 3.000 que faltan en el efectivo.
    const mechanic = open.mechanics.reduce((sum, m) => sum + m.amount, 0);
    const refunds = open.refunds.map((r) => ({ saleId: r.saleId, accountId: r.paidAccountId ?? acc('Efectivo') }));
    const counted = open.accounts.map((a) => {
      const refunded = open.refunds.filter((r) => r.paidAccountId === a.id).reduce((sum, r) => sum + r.amount, 0);
      const cashOut = a.id === acc('Efectivo') ? mechanic + 10000 + 3000 : 0;
      return { accountId: a.id, amount: a.openingBalance + a.salesIn + a.manualIn - a.manualOut - refunded - cashOut };
    });
    const close = await app.request('POST', `/cash/days/${TODAY}/close`, { counted, lunchSeller: true, lunchMechanic: false, refunds });
    assert.equal(close.status, 200, JSON.stringify(close.body));

    const closed = await day();
    assert.equal(closed.status, 'CLOSED');
    assert.deepEqual(closed.profit.expenses, {
      expensesMisc: 2000,
      expensesLunch: 10000,
      expensesFees: 0,
      expensesBills: 0,
      expensesFreight: 0,
      discrepancy: -3000,
    });
    assert.deepEqual(closed.profit.totals, open.profit.totals, 'cerrar no cambia la ganancia de las ventas');
    assert.equal(dayUtility(closed.profit.totals, closed.profit.expenses), 215001 - 2000 - 10000 - 3000);

    // El mes (que solo tiene este día) da exactamente la misma utilidad.
    const month = (await app.request<MonthView>('GET', `/cash/months/${TODAY.slice(0, 7)}`)).body;
    assert.equal(month.utility, dayUtility(closed.profit.totals, closed.profit.expenses));
    assert.equal(month.figures.usedParts, 40000 + 20000, 'en el mes, los comprados por fuera van con los de segunda');
  });
});
