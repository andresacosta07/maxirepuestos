import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { bogotaDay } from '@maxi/shared';
import { createProduct, move } from './helpers/factories';
import { startTestApp, type TestApp } from './helpers/test-app';

interface SaleBody {
  id: string;
  code: string;
  channel: string;
  commission: number;
  total: number;
  status: string;
}

interface DayBody {
  marketplaceFees: number;
  accounts: Array<{ name: string; salesIn: number; openingBalance: number }>;
  refunds: Array<{ code: string; amount: number }>;
}

const TODAY = bogotaDay(new Date());

describe('ventas por Mercado Libre', () => {
  let app: TestApp;
  let ml: string;
  let cash: string;
  let productId: string;

  before(async () => {
    app = await startTestApp();
    ml = (await app.prisma.paymentAccount.findFirstOrThrow({ where: { name: 'Mercado Libre' } })).id;
    cash = (await app.prisma.paymentAccount.findFirstOrThrow({ where: { name: 'Efectivo' } })).id;
    productId = (await createProduct(app, { costGross: 100000 })).id; // cost with VAT 119.000
    await move(app, productId, 'IN', 10);
    await app.request('POST', '/cash/setup', {
      openingDate: TODAY,
      lunchAmount: 10000,
      balances: [
        { accountId: ml, amount: 629000 },
        { accountId: cash, amount: 1000000 },
      ],
    });
  });
  after(async () => {
    await app.close();
  });

  const sell = (extra: Record<string, unknown>, client = app.vendedor) =>
    client.request<SaleBody>('POST', '/sales', { lines: [{ type: 'PRODUCT', productId, quantity: 1, unitPrice: 200000 }], ...extra });

  it('guarda el canal y la comisión; la cuenta recibe el valor neto y el cuadre lo muestra', async () => {
    const res = await sell({ channel: 'MERCADO_LIBRE', commission: 28000, payments: [{ accountId: ml, amount: 200000 }] });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.deepEqual(
      { channel: res.body.channel, commission: res.body.commission, status: res.body.status },
      { channel: 'MERCADO_LIBRE', commission: 28000, status: 'PAID' },
    );

    const day = (await app.request<DayBody>('GET', `/cash/days/${TODAY}`)).body;
    assert.equal(day.accounts.find((a) => a.name === 'Mercado Libre')?.salesIn, 172000, 'entra 200.000 − 28.000 de comisión');
    assert.equal(day.marketplaceFees, 28000);
    const overview = (await app.request<{ accounts: Array<{ name: string; balance: number }> }>('GET', '/cash')).body;
    assert.equal(overview.accounts.find((a) => a.name === 'Mercado Libre')?.balance, 629000 + 172000);
  });

  it('una venta en la tienda no lleva comisión y el canal por defecto es la tienda', async () => {
    const res = await sell({ payments: [{ accountId: cash, amount: 200000 }] });
    assert.deepEqual({ channel: res.body.channel, commission: res.body.commission }, { channel: 'SHOP', commission: 0 });
    assert.equal((await sell({ commission: 5000, payments: [{ accountId: cash, amount: 200000 }] })).status, 400);
  });

  it('Mercado Libre se paga completa con una sola cuenta y la comisión debe ser menor a la venta', async () => {
    assert.equal(
      (
        await sell({
          channel: 'MERCADO_LIBRE',
          commission: 28000,
          payments: [{ accountId: ml, amount: 100000 }],
          customerName: 'ana',
          customerPhone: '3001234567',
        })
      ).status,
      400,
    );
    assert.equal((await sell({ channel: 'MERCADO_LIBRE', commission: 28000, payments: [] })).status, 400);
    assert.equal((await sell({ channel: 'MERCADO_LIBRE', commission: 200000, payments: [{ accountId: ml, amount: 200000 }] })).status, 400);
    assert.equal((await sell({ channel: 'OTRO', payments: [] })).status, 400);
  });

  it('la utilidad real (solo administrador) descuenta la comisión de lo que ganó el repuesto', async () => {
    const sale = (await sell({ channel: 'MERCADO_LIBRE', commission: 28000, payments: [{ accountId: ml, amount: 200000 }] })).body;
    const profit = await app.request<{ productsProfit: number; commission: number; gross: number; real: number }>('GET', `/sales/${sale.id}/profit`);
    assert.equal(profit.status, 200, JSON.stringify(profit.body));
    assert.deepEqual(
      { products: profit.body.productsProfit, commission: profit.body.commission, gross: profit.body.gross, real: profit.body.real },
      { products: 81000, commission: 28000, gross: 81000, real: 53000 },
    );
    assert.equal((await app.vendedor.request('GET', `/sales/${sale.id}/profit`)).status, 403);
    assert.equal((await app.request('GET', '/sales/no-existe/profit')).status, 404);
    assert.doesNotMatch(JSON.stringify((await app.vendedor.request('GET', `/sales/${sale.id}`)).body), /unitCost|productsProfit|real/);
  });

  it('al anular una venta de Mercado Libre, lo que se devuelve es lo que realmente entró a la cuenta', async () => {
    const sale = (await sell({ channel: 'MERCADO_LIBRE', commission: 28000, payments: [{ accountId: ml, amount: 200000 }] })).body;
    assert.equal((await app.request('POST', `/sales/${sale.id}/void`, { reason: 'el comprador canceló' })).status, 200);
    const day = (await app.request<DayBody>('GET', `/cash/days/${TODAY}`)).body;
    assert.deepEqual(
      day.refunds.filter((r) => r.code === sale.code).map((r) => r.amount),
      [172000],
    );
  });
});
