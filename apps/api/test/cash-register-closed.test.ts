import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { bogotaDay, type RegisterStatus } from '@maxi/shared';
import { createProduct, getProduct, move } from './helpers/factories';
import { startTestApp, type TestApp } from './helpers/test-app';

/**
 * CAJA CERRADA = NO SE MUEVE PLATA (decisión del usuario 2026-12-01): con la caja de hoy cerrada no se registran ventas, abonos ni
 * anulaciones (quedarían por fuera del cierre: la mitad del mecánico y la devolución nunca se registrarían). Un administrador reabre
 * el día y entonces sí se puede.
 */

interface DayView {
  status: string;
  accounts: Array<{ id: string; openingBalance: number; salesIn: number; manualIn: number; manualOut: number }>;
}
interface SaleBody {
  id: string;
  balance: number;
  status: string;
}

const TODAY = bogotaDay(new Date());

describe('caja de hoy cerrada: no se vende, no se abona, no se anula', () => {
  let app: TestApp;
  let cash: string;
  let productId: string;
  let credit: SaleBody;
  let paid: SaleBody;

  const saleBody = (amount: number) => ({
    lines: [{ type: 'PRODUCT', productId, quantity: 1, unitPrice: 200000 }],
    payments: amount > 0 ? [{ accountId: cash, amount }] : [],
    customerName: 'cliente de prueba',
    customerPhone: '3001234567',
  });
  const sell = (amount: number) => app.vendedor.request<SaleBody & { message: string }>('POST', '/sales', saleBody(amount));
  const status = async () => (await app.vendedor.request<RegisterStatus>('GET', '/sales/register')).body;
  const counts = async () => ({
    sales: await app.prisma.sale.count(),
    payments: await app.prisma.salePayment.count(),
    movements: await app.prisma.stockMovement.count(),
    stock: (await getProduct(app, productId)).stockOnHand,
  });
  const closedFor = (res: { status: number; body: { message: string } }, what: string) => {
    assert.equal(res.status, 422, JSON.stringify(res.body));
    assert.match(res.body.message, new RegExp(`^La caja de hoy ya se cerró: no se pueden ${what}`));
  };

  before(async () => {
    app = await startTestApp();
    cash = (await app.prisma.paymentAccount.findFirstOrThrow({ where: { name: 'Efectivo' } })).id;
    const setup = await app.request('POST', '/cash/setup', { openingDate: TODAY, lunchAmount: 10000, balances: [{ accountId: cash, amount: 100000 }] });
    assert.equal(setup.status, 201, JSON.stringify(setup.body));
    productId = (await createProduct(app, { costGross: 100000 })).id;
    await move(app, productId, 'IN', 10);
    credit = (await sell(50000)).body;
    paid = (await sell(200000)).body;
    assert.equal(credit.status, 'OPEN');
  });
  after(async () => {
    await app.close();
  });

  it('con la caja abierta, Ventas sabe que se puede vender', async () => {
    assert.deepEqual(await status(), { day: TODAY, closed: false });
  });

  it('al cerrar la caja de hoy se rechazan la venta, el abono y la anulación, y no se guarda nada', async () => {
    const view = (await app.request<DayView>('GET', `/cash/days/${TODAY}`)).body;
    const counted = view.accounts.map((a) => ({ accountId: a.id, amount: a.openingBalance + a.salesIn + a.manualIn - a.manualOut }));
    const close = await app.request<DayView>('POST', `/cash/days/${TODAY}/close`, { lunchSeller: false, lunchMechanic: false, refunds: [], counted });
    assert.equal(close.status, 200, JSON.stringify(close.body));
    assert.deepEqual(await status(), { day: TODAY, closed: true });

    const before = await counts();
    closedFor(await sell(200000), 'registrar ventas');
    closedFor(await app.request('POST', '/sales', saleBody(200000)), 'registrar ventas');
    closedFor(await app.vendedor.request('POST', `/sales/${credit.id}/payments`, { accountId: cash, amount: 10000 }), 'recibir abonos');
    closedFor(await app.request('POST', `/sales/${paid.id}/void`, { reason: 'el cliente devolvió el repuesto' }), 'anular ventas');
    assert.deepEqual(await counts(), before, 'ni ventas, ni pagos, ni movimientos de stock');
  });

  it('el administrador reabre el día y entonces sí se puede vender, abonar y anular', async () => {
    const reopen = await app.request('POST', `/cash/days/${TODAY}/reopen`, { reason: 'llegó un cliente después del cierre' });
    assert.equal(reopen.status, 200, JSON.stringify(reopen.body));
    assert.deepEqual(await status(), { day: TODAY, closed: false });

    assert.equal((await sell(200000)).status, 201);
    const payment = await app.vendedor.request<SaleBody>('POST', `/sales/${credit.id}/payments`, { accountId: cash, amount: 10000 });
    assert.equal(payment.status, 201, JSON.stringify(payment.body));
    assert.equal(payment.body.balance, 140000);
    assert.equal((await app.request<SaleBody>('POST', `/sales/${paid.id}/void`, { reason: 'el cliente devolvió el repuesto' })).body.status, 'VOID');
  });
});
