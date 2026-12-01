import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { addDays, bogotaDay } from '@maxi/shared';
import { createProduct, move, type ProductBody } from './helpers/factories';
import { startTestApp, type TestApp } from './helpers/test-app';

const TODAY = bogotaDay(new Date());

interface Collected {
  accounts: Array<{ name: string; payments: number; amount: number; fee: number; net: number }>;
  total: { payments: number; amount: number; fee: number; net: number };
  reconciliation: { sold: number; salesCount: number; credit: number; earlier: number; earlierPayments: number; voided: number; fees: number; net: number };
}

describe('«Ventas realizadas»: cómo se pagó cada venta y lo cobrado por cuenta (decisión del usuario 2026-12-01)', () => {
  let app: TestApp;
  let product: ProductBody;
  const account: Record<string, string> = {};

  before(async () => {
    app = await startTestApp();
    for (const name of ['Efectivo', 'Nequi Andres', 'Mercado Libre'])
      account[name] = (await app.prisma.paymentAccount.findFirstOrThrow({ where: { name } })).id;
    product = await createProduct(app, { costGross: 10000 });
    await move(app, product.id, 'IN', 50);
    assert.equal(
      (await app.request('POST', '/cash/setup', { openingDate: addDays(TODAY, -1), lunchAmount: 0, balances: [{ accountId: account.Efectivo, amount: 0 }] }))
        .status,
      201,
    );

    const sell = async (payments: Array<[string, number]>, extra: Record<string, unknown> = {}, quantity = 1) => {
      const res = await app.request<{ id: string }>('POST', '/sales', {
        lines: [{ type: 'PRODUCT', productId: product.id, quantity, unitPrice: 100000 }],
        payments: payments.map(([name, amount]) => ({ accountId: account[name], amount })),
        ...extra,
      });
      assert.equal(res.status, 201, JSON.stringify(res.body));
      return res.body.id;
    };
    await sell([['Efectivo', 100000]]);
    await sell(
      [
        ['Efectivo', 78000],
        ['Nequi Andres', 122000],
      ],
      {},
      2,
    );
    await sell([['Mercado Libre', 100000]], { channel: 'MERCADO_LIBRE', commission: 14000 });
    // Una venta a crédito de AYER que hoy recibe un abono: entra en lo cobrado de hoy (como en el cierre de caja).
    const credit = await sell([], { customerName: 'juan', customerPhone: '3001234567' });
    await app.prisma.sale.update({ where: { id: credit }, data: { createdAt: new Date(Date.now() - 86_400_000) } });
    assert.equal((await app.request('POST', `/sales/${credit}/payments`, { accountId: account.Efectivo, amount: 40000 })).status, 201);
  });
  after(async () => {
    await app.close();
  });

  it('cada venta de la lista dice con qué cuentas se pagó', async () => {
    const res = await app.request<{ items: Array<{ paidBy: Array<{ account: string; amount: number }> }> }>('GET', '/sales');
    const paidBy = res.body.items.map((s) => s.paidBy.map((p) => `${p.account} ${p.amount}`).join(' + '));
    assert.ok(paidBy.includes('Efectivo 78000 + Nequi Andres 122000'), JSON.stringify(paidBy));
    assert.ok(paidBy.includes('Mercado Libre 100000'));
  });

  it('lo cobrado hoy por cuenta, con Mercado Libre neto y los abonos de ventas de otros días', async () => {
    const res = await app.request<Collected>('GET', `/sales/collected?from=${TODAY}&to=${TODAY}`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual(
      res.body.accounts.map((a) => [a.name, a.payments, a.amount, a.fee, a.net]),
      [
        ['Efectivo', 3, 218000, 0, 218000],
        ['Nequi Andres', 1, 122000, 0, 122000],
        ['Mercado Libre', 1, 100000, 14000, 86000],
      ],
    );
    assert.deepEqual(res.body.total, { payments: 5, amount: 440000, fee: 14000, net: 426000 });
    // El cuadre: 3 ventas de hoy por 400.000 (la de crédito es de AYER) − comisión 14.000 + su abono de hoy 40.000 = 426.000.
    assert.deepEqual(res.body.reconciliation, {
      sold: 400000,
      salesCount: 3,
      credit: 0,
      earlier: 40000,
      earlierPayments: 1,
      voided: 0,
      fees: 14000,
      net: 426000,
    });
  });

  it('da EXACTAMENTE lo mismo que el cierre de caja de ese día, cuenta por cuenta', async () => {
    const collected = (await app.request<Collected>('GET', `/sales/collected?from=${TODAY}&to=${TODAY}`)).body;
    const day = (await app.request<{ accounts: Array<{ name: string; salesIn: number }> }>('GET', `/cash/days/${TODAY}`)).body;
    const fromCash = Object.fromEntries(day.accounts.filter((a) => a.salesIn !== 0).map((a) => [a.name, a.salesIn]));
    assert.deepEqual(Object.fromEntries(collected.accounts.map((a) => [a.name, a.net])), fromCash);
  });

  it('el vendedor también lo ve; fechas al revés son un error', async () => {
    assert.equal((await app.vendedor.request('GET', `/sales/collected?from=${TODAY}&to=${TODAY}`)).status, 200);
    assert.equal((await app.request('GET', `/sales/collected?from=${TODAY}&to=${addDays(TODAY, -1)}`)).status, 400);
    assert.equal((await app.request('GET', '/sales/collected')).status, 400);
  });
});
