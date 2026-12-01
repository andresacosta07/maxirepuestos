import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { addDays, bogotaDay, type TransferList } from '@maxi/shared';
import { startTestApp, type TestApp } from './helpers/test-app';

/**
 * SIN SALDO NO SALE PLATA (decisión del usuario 2026-12-01): ningún pago de factura, gasto, comisión, retiro, ajuste, traslado ni
 * anulación puede dejar una cuenta en negativo según los libros; ni el día del movimiento ni hoy.
 */

interface DayView {
  accounts: Array<{ name: string; openingBalance: number; salesIn: number; manualIn: number; manualOut: number }>;
  entries: Array<{ id: string; type: string; accountName: string; amount: number }>;
}

const TODAY = bogotaDay(new Date());
const D1 = addDays(TODAY, -1);

describe('sin saldo no sale plata', () => {
  let app: TestApp;
  const id: Record<string, string> = {};
  const acc = (name: string) => id[name] as string;

  before(async () => {
    app = await startTestApp();
    for (const name of ['Efectivo', 'Nequi Andres', 'Nequi Arturo']) id[name] = (await app.prisma.paymentAccount.findFirstOrThrow({ where: { name } })).id;
    const setup = await app.request('POST', '/cash/setup', {
      openingDate: D1,
      lunchAmount: 10000,
      balances: [
        { accountId: acc('Efectivo'), amount: 100000 },
        { accountId: acc('Nequi Andres'), amount: 50000 },
      ],
    });
    assert.equal(setup.status, 201, JSON.stringify(setup.body));
  });
  after(async () => {
    await app.close();
  });

  const view = async (day: string) => (await app.request<DayView>('GET', `/cash/days/${day}`)).body;
  const balance = async (name: string, day = TODAY) => {
    const a = (await view(day)).accounts.find((x) => x.name === name);
    return a ? a.openingBalance + a.salesIn + a.manualIn - a.manualOut : NaN;
  };
  const entry = (body: Record<string, unknown>) => app.request<{ message: string }>('POST', '/cash/entries', body);
  const transfer = (from: string, to: string, amount: number, day = TODAY) =>
    app.request<{ message: string }>('POST', '/cash/transfers', { day, fromAccountId: acc(from), toAccountId: acc(to), amount });
  const rejected = (res: { status: number; body: { message: string } }, account: string) => {
    assert.equal(res.status, 422, JSON.stringify(res.body));
    assert.match(res.body.message, new RegExp(`^${account} no tiene saldo suficiente`));
  };

  it('un gasto, una comisión, un retiro o un ajuste no pueden dejar la cuenta en negativo', async () => {
    const tooMuch = await entry({ type: 'EXPENSE', day: TODAY, amount: 100001, note: 'más de lo que hay' });
    rejected(tooMuch, 'Efectivo');
    assert.match(tooMuch.body.message, /tiene \$\s100\.000 y salen \$\s100\.001/, 'dice cuánto hay y cuánto sale');
    rejected(await entry({ type: 'FEE', day: TODAY, accountId: acc('Nequi Arturo'), amount: 1000, note: 'cargo' }), 'Nequi Arturo');
    rejected(await entry({ type: 'WITHDRAWAL', day: TODAY, accountId: acc('Nequi Arturo'), amount: 1000, note: 'retiro' }), 'Nequi Arturo');
    rejected(await entry({ type: 'DISCREPANCY', day: TODAY, accountId: acc('Nequi Arturo'), amount: -1000, note: 'ajuste' }), 'Nequi Arturo');
    assert.equal((await view(TODAY)).entries.length, 0, 'no se guardó nada');

    assert.equal((await entry({ type: 'EXPENSE', day: TODAY, amount: 20000, note: 'bolsas' })).status, 201, 'lo que alcanza sí pasa');
    assert.equal((await entry({ type: 'DISCREPANCY', day: TODAY, accountId: acc('Nequi Arturo'), amount: 1000, note: 'sobrante' })).status, 201);
    assert.equal(await balance('Efectivo'), 80000);
  });

  it('un traslado necesita saldo en la cuenta de origen', async () => {
    rejected(await transfer('Nequi Arturo', 'Efectivo', 1001), 'Nequi Arturo');
    assert.equal((await transfer('Efectivo', 'Nequi Arturo', 30000)).status, 201);
    assert.deepEqual([await balance('Efectivo'), await balance('Nequi Arturo')], [50000, 31000]);
  });

  it('un pago de factura no sale de una cuenta sin saldo; con un traslado antes, sí', async () => {
    const bill = await app.request<{ id: string }>('POST', '/payables', { kind: 'RENT', description: 'arriendo', amount: 80000 });
    assert.equal(bill.status, 201, JSON.stringify(bill.body));
    const pay = () =>
      app.request<{ message: string; status: string }>('POST', `/payables/${bill.body.id}/pay`, {
        accountId: acc('Nequi Andres'),
        amount: 80000,
        settle: true,
      });

    const first = await pay();
    rejected(first, 'Nequi Andres');
    assert.match(first.body.message, /tiene \$\s50\.000 y salen \$\s80\.000/);
    const still = await app.prisma.payable.findUniqueOrThrow({ where: { id: bill.body.id }, select: { status: true, paidTotal: true } });
    assert.deepEqual(still, { status: 'OPEN', paidTotal: 0 }, 'la factura sigue debiéndose');

    assert.equal((await transfer('Efectivo', 'Nequi Andres', 30000)).status, 201);
    const second = await pay();
    assert.equal(second.status, 200, JSON.stringify(second.body));
    assert.equal(second.body.status, 'PAID');
    assert.equal(await balance('Nequi Andres'), 0, 'queda justo en cero, nunca en negativo');
  });

  it('anular la entrada de un traslado cuya plata ya salió se rechaza; anulando primero la salida, sí', async () => {
    assert.equal((await entry({ type: 'FEE', day: TODAY, accountId: acc('Nequi Arturo'), amount: 31000, note: 'cargo' })).status, 201);
    const entries = (await view(TODAY)).entries;
    const transferLeg = entries.find((e) => e.type === 'TRANSFER' && e.accountName === 'Nequi Arturo');
    const fee = entries.find((e) => e.type === 'FEE');
    rejected(await app.request<{ message: string }>('POST', `/cash/entries/${transferLeg?.id}/void`, { reason: 'error' }), 'Nequi Arturo');

    assert.equal((await app.request('POST', `/cash/entries/${fee?.id}/void`, { reason: 'no era' })).status, 200);
    assert.equal((await app.request('POST', `/cash/entries/${transferLeg?.id}/void`, { reason: 'error' })).status, 200);
    assert.deepEqual([await balance('Efectivo'), await balance('Nequi Arturo')], [50000, 1000]);
  });

  it('en un día anterior abierto: no sirve la plata que llegó después, ni se puede dejar hoy en negativo', async () => {
    // Hoy pasan 10.000 a Nequi Arturo; al final de ayer solo tenía 0 (el sobrante de 1.000 es de hoy).
    assert.equal((await transfer('Efectivo', 'Nequi Arturo', 10000)).status, 201);
    rejected(await entry({ type: 'WITHDRAWAL', day: D1, accountId: acc('Nequi Arturo'), amount: 5000, note: 'retiro de ayer' }), 'Nequi Arturo');

    // El efectivo tenía 100.000 al final de ayer, pero hoy tiene 40.000: un gasto de ayer por 60.000 dejaría hoy en negativo.
    assert.deepEqual([await balance('Efectivo', D1), await balance('Efectivo')], [100000, 40000]);
    rejected(await entry({ type: 'EXPENSE', day: D1, amount: 60000, note: 'gasto de ayer' }), 'Efectivo');
    assert.equal((await entry({ type: 'EXPENSE', day: D1, amount: 40000, note: 'gasto de ayer' })).status, 201);
    assert.equal(await balance('Efectivo'), 0);
  });

  it('el registro de traslados: uno por fila (origen → destino), del más reciente al más antiguo, con los anulados marcados', async () => {
    const consigned = await app.request('POST', '/cash/transfers', {
      day: TODAY,
      fromAccountId: acc('Nequi Arturo'),
      toAccountId: acc('Efectivo'),
      amount: 1000,
      note: 'CONSIGNACIÓN',
    });
    assert.equal(consigned.status, 201, JSON.stringify(consigned.body));

    const res = await app.request<TransferList>('GET', `/cash/transfers?from=${D1}&to=${TODAY}`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual(
      res.body.items.map((t) => [t.day, t.from.name, t.to.name, t.amount, t.note, t.voided?.reason ?? null]),
      [
        [TODAY, 'Nequi Arturo', 'Efectivo', 1000, 'CONSIGNACIÓN', null],
        [TODAY, 'Efectivo', 'Nequi Arturo', 10000, null, null],
        [TODAY, 'Efectivo', 'Nequi Andres', 30000, null, null],
        [TODAY, 'Efectivo', 'Nequi Arturo', 30000, null, 'error'],
      ],
    );
    assert.equal(typeof res.body.items[3]?.voided?.by, 'string', 'dice quién lo anuló');
    assert.deepEqual(res.body.total, { count: 3, amount: 41000 }, 'el total no cuenta los anulados');

    assert.equal((await app.request<TransferList>('GET', `/cash/transfers?from=${D1}&to=${D1}`)).body.items.length, 0, 'ayer no hubo traslados');
    assert.equal((await app.request('GET', `/cash/transfers?from=${TODAY}&to=${D1}`)).status, 400, 'fechas al revés');
    assert.equal((await app.request('GET', '/cash/transfers')).status, 400);
    assert.equal((await app.vendedor.request('GET', `/cash/transfers?from=${D1}&to=${TODAY}`)).status, 403, 'solo el administrador');
  });
});
