import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { bogotaDay, buildReceipt, type SaleCashMovement, type SaleDetail, type SaleProfitResponse } from '@maxi/shared';
import { startTestApp, type TestApp } from './helpers/test-app';

/**
 * REPUESTOS COMPRADOS POR FUERA (2026-12-03, decisión del usuario): una línea de la venta con lo que costó la compra, a cuánto se
 * vende y de qué cuenta salió la plata. La compra mueve esa cuenta en la MISMA transacción y la ganancia es venta − compra (100 %
 * del taller). Si el cliente paga en otra cuenta NO se hace ningún traslado: baja la cuenta de la compra y sube la del pago, que es
 * lo que realmente pasó (decisión del usuario, 2026-12-03: se quitó la «reposición» automática).
 */

interface DayView {
  status: string;
  accounts: Array<{
    id: string;
    name: string;
    openingBalance: number;
    salesIn: number;
    manualIn: number;
    manualOut: number;
    snapshot: { expected: number; difference: number } | null;
  }>;
  entries: Array<{ id: string; type: string; accountName: string; amount: number; note: string | null; source: string }>;
  cancelledSales: Array<{
    saleId: string;
    paid: Array<{ accountId: string; amount: number }>;
    purchases: Array<{ accountId: string; amount: number }>;
    returns: Array<{ accountId: string; amount: number }>;
    refunds: Array<{ accountId: string; amount: number }>;
  }>;
  refunds: Array<{ saleId: string; code: string; amount: number; paidAccountId: string | null }>;
}
interface MonthView {
  figures: Record<string, number>;
}

const TODAY = bogotaDay(new Date());

describe('repuestos comprados por fuera', () => {
  let app: TestApp;
  const id: Record<string, string> = {};
  const acc = (name: string) => id[name] as string;

  const outside = (description: string, unitCost: number, unitPrice: number, from = 'Efectivo', quantity = 1) => ({
    type: 'OUTSIDE_PART',
    description,
    quantity,
    unitCost,
    unitPrice,
    purchaseAccountId: acc(from),
  });
  const customer = { customerName: 'cliente de prueba', customerPhone: '3001234567' };
  const sell = (lines: unknown[], payments: unknown[], extra: Record<string, unknown> = {}, as: 'admin' | 'vendedor' = 'vendedor') =>
    (as === 'admin' ? app : app.vendedor).request<SaleDetail & { message: string }>('POST', '/sales', { lines, payments, ...customer, ...extra });
  const pay = (account: string, amount: number) => ({ accountId: acc(account), amount });
  const day = async () => (await app.request<DayView>('GET', `/cash/days/${TODAY}`)).body;
  const account = async (name: string) => (await day()).accounts.find((a) => a.name === name);
  /** Lo que tiene una cuenta según los libros: apertura + pagos de ventas + movimientos. */
  const balance = async (name: string) => {
    const a = await account(name);
    assert.ok(a, name);
    return a.openingBalance + a.salesIn + a.manualIn - a.manualOut;
  };
  const kinds = (movements: SaleCashMovement[]) => movements.map((m) => `${m.kind}:${m.account}:${m.amount}`);

  let yesterdayCase: SaleDetail;

  before(async () => {
    app = await startTestApp();
    for (const name of ['Efectivo', 'Cuenta Juan', 'Nequi Andres']) id[name] = (await app.prisma.paymentAccount.findFirstOrThrow({ where: { name } })).id;
    const setup = await app.request('POST', '/cash/setup', {
      openingDate: TODAY,
      lunchAmount: 10000,
      balances: [{ accountId: acc('Efectivo'), amount: 500000 }],
    });
    assert.equal(setup.status, 201, JSON.stringify(setup.body));
  });
  after(async () => {
    await app.close();
  });

  it('el caso de ayer: brazo axial 30.000→35.000 y empaques 94.000→94.000 del efectivo, el cliente paga 129.000 a Cuenta Juan', async () => {
    const res = await sell([outside('BRAZO AXIAL', 30000, 35000), outside('EMPAQUES', 94000, 94000)], [pay('Cuenta Juan', 129000)]);
    assert.equal(res.status, 201, JSON.stringify(res.body));
    yesterdayCase = res.body;
    // La venta lleva el valor REAL (lo que pagó el cliente): no hace falta una factura «por debajo».
    assert.equal(res.body.total, 129000);
    assert.equal(res.body.status, 'PAID');
    assert.deepEqual(kinds(res.body.cashMovements).sort(), ['PURCHASE:Efectivo:30000', 'PURCHASE:Efectivo:94000'].sort());
    // Lo que realmente pasó: el efectivo bajó lo que costó la compra y Cuenta Juan subió lo que pagó el cliente.
    assert.equal(await balance('Efectivo'), 500000 - 124000);
    assert.equal(await balance('Cuenta Juan'), 129000);
  });

  it('en «Movimientos del día» se ven las compras, con el consecutivo de la venta y los valores, y ningún traslado', async () => {
    const entries = (await day()).entries;
    const code = yesterdayCase.code;
    const purchases = entries.filter((e) => e.type === 'PART_PURCHASE');
    assert.deepEqual(
      purchases.map((e) => e.amount).sort((a, b) => a - b),
      [-94000, -30000],
    );
    assert.ok(purchases.every((e) => e.source === 'SALE' && e.accountName === 'Efectivo'));
    const brazo = purchases.find((e) => e.amount === -30000);
    assert.match(brazo?.note ?? '', new RegExp(`${code}.*BRAZO AXIAL.*1 ×`));
    assert.equal(entries.filter((e) => e.type === 'TRANSFER').length, 0);
  });

  it('la ganancia es venta − compra, 100 % del taller (el brazo gana 5.000; los empaques, 0)', async () => {
    const profit = (await app.request<SaleProfitResponse>('GET', `/sales/${yesterdayCase.id}/profit`)).body;
    assert.equal(profit.outsideParts, 5000);
    assert.equal(profit.real, 5000);
    assert.equal(profit.productsProfit, 0);
  });

  it('el comprobante del cliente no muestra costos ni movimientos de caja', async () => {
    const detail = (await app.request<SaleDetail>('GET', `/sales/${yesterdayCase.id}`)).body;
    const receipt = JSON.stringify(buildReceipt(detail));
    assert.match(receipt, /BRAZO AXIAL/);
    assert.doesNotMatch(receipt, /Compra por fuera|30\.000|124\.000|Cuenta Juan|Efectivo/);
    const pdf = await app.download(`/sales/${yesterdayCase.id}/receipt.pdf`);
    assert.equal(pdf.status, 200);
    assert.equal(pdf.contentType, 'application/pdf');
  });

  it('si el cliente paga en otra cuenta, solo baja la de la compra y sube la del pago (no hay traslado)', async () => {
    const res = await sell([outside('RODAMIENTO', 40000, 50000)], [pay('Cuenta Juan', 50000)]);
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.deepEqual(kinds(res.body.cashMovements), ['PURCHASE:Efectivo:40000']);
    assert.equal(await balance('Efectivo'), 500000 - 124000 - 40000);
    assert.equal(await balance('Cuenta Juan'), 129000 + 50000);
  });

  it('si el cliente paga en la misma cuenta de la compra, el efectivo solo sube la ganancia', async () => {
    const res = await sell([outside('TERMINAL', 20000, 30000)], [pay('Efectivo', 30000)]);
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.deepEqual(kinds(res.body.cashMovements), ['PURCHASE:Efectivo:20000']);
    assert.equal(await balance('Efectivo'), 500000 - 124000 - 40000 + 10000);
  });

  it('a crédito: la compra sale de la cuenta y entra solo lo que el cliente pagó', async () => {
    const res = await sell([outside('BUJE', 30000, 40000)], [pay('Nequi Andres', 10000)]);
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.status, 'OPEN');
    assert.deepEqual(kinds(res.body.cashMovements), ['PURCHASE:Efectivo:30000']);
    assert.equal(await balance('Efectivo'), 500000 - 124000 - 40000 + 10000 - 30000);
    assert.equal(await balance('Nequi Andres'), 10000);
  });

  it('el campo «restock» de la versión anterior ya no existe: la API lo rechaza (esquema estricto)', async () => {
    const res = await sell([outside('SOPORTE X', 1000, 2000)], [pay('Efectivo', 2000)], { restock: true });
    assert.equal(res.status, 400, JSON.stringify(res.body));
  });

  it('sin saldo no sale plata: si la cuenta no alcanza no se guarda nada (ni venta ni movimientos)', async () => {
    const before = { sales: await app.prisma.sale.count(), entries: await app.prisma.cashEntry.count() };
    const res = await sell([outside('MOTOR COMPLETO', 2_000_000, 2_200_000)], [pay('Cuenta Juan', 2_200_000)]);
    assert.equal(res.status, 422, JSON.stringify(res.body));
    assert.match(res.body.message, /Efectivo no tiene saldo suficiente/);
    assert.deepEqual({ sales: await app.prisma.sale.count(), entries: await app.prisma.cashEntry.count() }, before);
  });

  it('el vendedor no puede vender por debajo de lo que costó; el administrador sí (con pérdida)', async () => {
    const below = await sell([outside('CAUCHO', 10000, 8000)], [pay('Efectivo', 8000)]);
    assert.equal(below.status, 422, JSON.stringify(below.body));
    assert.match(below.body.message, /no puede ser menor a lo que costó la compra/);
    const same = await sell([outside('CAUCHO', 10000, 10000)], [pay('Efectivo', 10000)]);
    assert.equal(same.status, 201, JSON.stringify(same.body));
    const loss = await sell([outside('CAUCHO ADMIN', 10000, 8000)], [pay('Efectivo', 8000)], {}, 'admin');
    assert.equal(loss.status, 201, JSON.stringify(loss.body));
    const profit = (await app.request<SaleProfitResponse>('GET', `/sales/${loss.body.id}/profit`)).body;
    assert.equal(profit.real, -2000);
  });

  it('valida la línea: cuenta obligatoria y activa, valores positivos y campos desconocidos', async () => {
    const noAccount = await sell([{ ...outside('X REPUESTO', 1000, 2000), purchaseAccountId: '' }], [pay('Efectivo', 2000)]);
    assert.equal(noAccount.status, 400);
    const free = await sell([outside('X REPUESTO', 0, 2000)], [pay('Efectivo', 2000)]);
    assert.equal(free.status, 400);
    const unknown = await sell([{ ...outside('X REPUESTO', 1000, 2000), extra: 1 }], [pay('Efectivo', 2000)]);
    assert.equal(unknown.status, 400);
    const missingAccount = await sell([{ ...outside('X REPUESTO', 1000, 2000), purchaseAccountId: 'no-existe' }], [pay('Efectivo', 2000)]);
    assert.equal(missingAccount.status, 422);
  });

  it('el cierre de mes cuenta la ganancia (con los repuestos de segunda) y la compra NO es un gasto del mes', async () => {
    const figures = (await app.request<MonthView>('GET', `/cash/months/${TODAY.slice(0, 7)}`)).body.figures;
    // Ganancias: 5.000 (caso de ayer) + 10.000 + 10.000 + 10.000 + 0 + (−2.000 del administrador).
    assert.equal(figures.usedParts, 33000);
    assert.equal(figures.expensesMisc, 0);
    assert.equal(figures.expenses, 0);
  });

  it('una compra hecha por una venta no se anula suelta: se deshace anulando la venta', async () => {
    const purchase = (await day()).entries.find((e) => e.type === 'PART_PURCHASE');
    const res = await app.request('POST', `/cash/entries/${purchase?.id}/void`, { reason: 'me equivoqué' });
    assert.equal(res.status, 422, JSON.stringify(res.body));
    assert.match((res.body as { message: string }).message, /anula la venta/);
  });

  it('al anular la venta la compra se da siempre por devuelta: la plata vuelve hoy a la cuenta de la compra', async () => {
    const before = await balance('Efectivo');
    const res = await app.request<SaleDetail>('POST', `/sales/${yesterdayCase.id}/void`, { reason: 'el cliente no lo quiso' });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.status, 'VOID');
    const returns = res.body.cashMovements.filter((m) => m.kind === 'RETURN');
    assert.deepEqual(
      returns.map((m) => m.amount).sort((a, b) => a - b),
      [30000, 94000],
    );
    assert.equal(await balance('Efectivo'), before + 124000);
  });

  it('anular otra venta devuelve solo la compra de ESA venta, y la opción «purchaseReturned» de la versión anterior ya no existe', async () => {
    const sale = (await sell([outside('SOPORTE', 15000, 20000)], [pay('Efectivo', 20000)])).body;
    const before = await balance('Efectivo');
    const old = await app.request('POST', `/sales/${sale.id}/void`, { reason: 'error de digitación', purchaseReturned: false });
    assert.equal(old.status, 400, JSON.stringify(old.body));
    const res = await app.request<SaleDetail>('POST', `/sales/${sale.id}/void`, { reason: 'error de digitación' });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual(
      res.body.cashMovements.filter((m) => m.kind === 'RETURN').map((m) => m.amount),
      [15000],
    );
    assert.equal(await balance('Efectivo'), before + 15000);
  });
});

/**
 * VENTA ANULADA CON UN REPUESTO POR FUERA (captura del dueño, 2026-12-03): lo que el cliente pagó se devuelve al cerrar el día y, por
 * defecto, sale de la cuenta donde él pagó (no siempre del efectivo); la tarjeta «Cobrado hoy» sabe cuánto de eso es de ventas anuladas.
 */
describe('venta anulada con repuesto por fuera: la devolución al cliente', () => {
  let app: TestApp;
  const id: Record<string, string> = {};
  before(async () => {
    app = await startTestApp();
    for (const name of ['Efectivo', 'Cuenta Juan']) id[name] = (await app.prisma.paymentAccount.findFirstOrThrow({ where: { name } })).id;
    const setup = await app.request('POST', '/cash/setup', {
      openingDate: TODAY,
      lunchAmount: 10000,
      balances: [{ accountId: id['Efectivo'], amount: 500000 }],
    });
    assert.equal(setup.status, 201, JSON.stringify(setup.body));
  });
  after(async () => {
    await app.close();
  });

  it('el día muestra de qué cuenta pagó el cliente y qué movió la venta hecha y anulada el mismo día', async () => {
    const sale = await app.request<SaleDetail>('POST', '/sales', {
      lines: [{ type: 'OUTSIDE_PART', description: 'AXIAL', quantity: 1, unitCost: 30000, unitPrice: 35000, purchaseAccountId: id['Efectivo'] }],
      payments: [{ accountId: id['Cuenta Juan'], amount: 35000 }],
    });
    assert.equal(sale.status, 201, JSON.stringify(sale.body));
    const before = (await app.request<DayView>('GET', `/cash/days/${TODAY}`)).body;
    assert.deepEqual(before.cancelledSales, []);
    assert.deepEqual(before.refunds, []);

    const voided = await app.request('POST', `/sales/${sale.body.id}/void`, { reason: 'prueba' });
    assert.equal(voided.status, 200, JSON.stringify(voided.body));

    const after = (await app.request<DayView>('GET', `/cash/days/${TODAY}`)).body;
    assert.deepEqual(after.cancelledSales, [
      {
        saleId: sale.body.id,
        paid: [{ accountId: id['Cuenta Juan'], amount: 35000 }],
        purchases: [{ accountId: id['Efectivo'], amount: 30000 }],
        returns: [{ accountId: id['Efectivo'], amount: 30000 }],
        refunds: [],
      },
    ]);
    assert.deepEqual(
      after.refunds.map((r) => [r.code, r.amount, r.paidAccountId]),
      [[sale.body.code, 35000, id['Cuenta Juan']]],
    );
    // La compra volvió al efectivo y lo cobrado por Cuenta Juan sigue ahí hasta que el cierre lo devuelva al cliente.
    const juan = after.accounts.find((a) => a.name === 'Cuenta Juan');
    assert.equal(juan?.salesIn, 35000);
    assert.deepEqual(
      after.entries
        .filter((e) => e.type === 'PART_PURCHASE' || e.type === 'PART_RETURN')
        .map((e) => e.amount)
        .sort((a, b) => a - b),
      [-30000, 30000],
    );
  });

  it('las tarjetas de saldo vuelven al valor original antes del cierre (la venta no deja rastro)', async () => {
    const overview = (await app.request<{ accounts: Array<{ name: string; balance: number }>; totalAsset: number }>('GET', '/cash')).body;
    const balance = (name: string) => overview.accounts.find((a) => a.name === name)?.balance;
    assert.equal(balance('Cuenta Juan'), 0);
    assert.equal(balance('Efectivo'), 500000);
    assert.equal(overview.totalAsset, 500000);
  });
});

describe('venta anulada con repuesto por fuera: el cierre del día lo deja todo como estaba', () => {
  let app: TestApp;
  const id: Record<string, string> = {};
  before(async () => {
    app = await startTestApp();
    for (const name of ['Efectivo', 'Cuenta Juan']) id[name] = (await app.prisma.paymentAccount.findFirstOrThrow({ where: { name } })).id;
    const setup = await app.request('POST', '/cash/setup', {
      openingDate: TODAY,
      lunchAmount: 10000,
      balances: [{ accountId: id['Efectivo'], amount: 500000 }],
    });
    assert.equal(setup.status, 201, JSON.stringify(setup.body));
  });
  after(async () => {
    await app.close();
  });

  it('vender (compra del efectivo, pago por Cuenta Juan), anular y cerrar devolviendo por la cuenta donde pagó: Efectivo y Cuenta Juan quedan como al empezar', async () => {
    const sale = await app.request<SaleDetail>('POST', '/sales', {
      lines: [{ type: 'OUTSIDE_PART', description: 'AXIAL', quantity: 1, unitCost: 30000, unitPrice: 35000, purchaseAccountId: id['Efectivo'] }],
      payments: [{ accountId: id['Cuenta Juan'], amount: 35000 }],
    });
    assert.equal(sale.status, 201, JSON.stringify(sale.body));
    assert.equal((await app.request('POST', `/sales/${sale.body.id}/void`, { reason: 'prueba' })).status, 200);

    const view = (await app.request<DayView>('GET', `/cash/days/${TODAY}`)).body;
    const refund = view.refunds[0];
    assert.ok(refund?.paidAccountId, 'la devolución sabe de qué cuenta pagó el cliente');
    // Lo que se cuenta es lo esperado: apertura + cobrado + otras entradas − otras salidas − la devolución (de la cuenta donde pagó).
    const counted = view.accounts.map((a) => ({
      accountId: a.id,
      amount: a.openingBalance + a.salesIn + a.manualIn - a.manualOut - (a.id === refund.paidAccountId ? refund.amount : 0),
    }));
    const closed = await app.request<DayView>('POST', `/cash/days/${TODAY}/close`, {
      counted,
      lunchSeller: false,
      lunchMechanic: false,
      refunds: [{ saleId: refund.saleId, accountId: refund.paidAccountId }],
    });
    assert.equal(closed.status, 200, JSON.stringify(closed.body));
    assert.equal(closed.body.status, 'CLOSED');

    const byName = Object.fromEntries(closed.body.accounts.map((a) => [a.name, a.snapshot]));
    assert.equal(byName['Efectivo']?.expected, 500000, 'el efectivo queda como al empezar (la compra volvió)');
    assert.equal(byName['Cuenta Juan']?.expected, 0, 'Cuenta Juan queda como al empezar (lo cobrado se devolvió al cliente)');
    assert.equal(byName['Efectivo']?.difference, 0);
    assert.equal(byName['Cuenta Juan']?.difference, 0);
    const refunds = closed.body.entries.filter((e) => e.type === 'REFUND');
    assert.deepEqual(
      refunds.map((e) => [e.accountName, e.amount]),
      [['Cuenta Juan', -35000]],
    );
    // Con el día cerrado la venta hecha y anulada hoy trae su devolución real, para que la pantalla la reste del cuadre.
    assert.deepEqual(closed.body.cancelledSales[0]?.refunds, [{ accountId: id['Cuenta Juan'], amount: 35000 }]);
  });
});

describe('repuestos comprados por fuera sin los libros de caja iniciados', () => {
  let app: TestApp;
  before(async () => {
    app = await startTestApp();
  });
  after(async () => {
    await app.close();
  });

  it('se pide primero escribir los saldos iniciales y no se guarda nada', async () => {
    const cash = (await app.prisma.paymentAccount.findFirstOrThrow({ where: { name: 'Efectivo' } })).id;
    const res = await app.request<{ message: string }>('POST', '/sales', {
      lines: [{ type: 'OUTSIDE_PART', description: 'BRAZO AXIAL', quantity: 1, unitCost: 30000, unitPrice: 35000, purchaseAccountId: cash }],
      payments: [{ accountId: cash, amount: 35000 }],
    });
    assert.equal(res.status, 422, JSON.stringify(res.body));
    assert.match(res.body.message, /saldos iniciales/);
    assert.equal(await app.prisma.sale.count(), 0);
  });
});
