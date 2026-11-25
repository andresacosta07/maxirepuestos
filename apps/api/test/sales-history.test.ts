import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createProduct, getProduct, move } from './helpers/factories';
import { startTestApp, type TestApp } from './helpers/test-app';

interface SaleBody {
  id: string;
  code: string;
  status: string;
  total: number;
  paidTotal: number;
  balance: number;
  voidReason: string | null;
  lines: unknown[];
  payments: Array<{ amount: number; account: { name: string } }>;
}

interface SalePage {
  items: Array<{ id: string; code: string; status: string; customerName: string | null; balance: number }>;
  total: number;
}

const bogotaDay = (offsetDays = 0): string => new Date(Date.now() - 5 * 3600_000 + offsetDays * 86_400_000).toISOString().slice(0, 10);

describe('historial, abonos y anulación de ventas', () => {
  let app: TestApp;
  let cash: string;
  let nequi: string;
  let productId: string;
  let labor: SaleBody; // JUAN PÉREZ, paid
  let credit: SaleBody; // ANA GÓMEZ, owes 100.000

  before(async () => {
    app = await startTestApp();
    cash = (await app.prisma.paymentAccount.findFirstOrThrow({ where: { name: 'Efectivo' } })).id;
    nequi = (await app.prisma.paymentAccount.findFirstOrThrow({ where: { name: 'Nequi Arturo' } })).id;
    await app.request('POST', '/sales-config/mechanics', { name: 'Carlos' });
    const product = await createProduct(app, { costGross: 100000 });
    productId = product.id;
    await move(app, productId, 'IN', 20);

    const first = await app.vendedor.request<SaleBody>('POST', '/sales', {
      lines: [{ type: 'LABOR', description: 'alineación', unitPrice: 100000 }],
      payments: [{ accountId: cash, amount: 100000 }],
      customerName: 'juan pérez',
      customerPhone: '300 123 4567',
      vehiclePlate: 'abc-123',
      vehicleModel: 'spark gt 2015',
    });
    assert.equal(first.status, 201, JSON.stringify(first.body));
    labor = first.body;

    const second = await app.vendedor.request<SaleBody>('POST', '/sales', {
      lines: [{ type: 'PRODUCT', productId, quantity: 1, unitPrice: 173000 }],
      payments: [{ accountId: cash, amount: 73000 }],
      customerName: 'ana gómez',
      customerPhone: '3109876543',
    });
    assert.equal(second.status, 201, JSON.stringify(second.body));
    credit = second.body;
  });
  after(async () => {
    await app.close();
  });

  const find = (query: string, client = app.vendedor) => client.request<SalePage>('GET', `/sales?${query}`);
  const codes = async (query: string) => (await find(query)).body.items.map((s) => s.code).sort();

  describe('historial', () => {
    it('lista las ventas, la más reciente primero, con su saldo, y el vendedor también la ve', async () => {
      const res = await find('');
      assert.equal(res.status, 200);
      assert.deepEqual(
        res.body.items.map((s) => s.code),
        [credit.code, labor.code],
      );
      assert.equal(res.body.items[0]?.balance, 100000);
      assert.doesNotMatch(JSON.stringify(res.body), /unitCost|listPrice|costWithIva|profit/i);
      assert.equal((await app.newClient().request('GET', '/sales')).status, 401);
    });

    it('busca por nombre (sin importar tildes ni mayúsculas), teléfono, placa, modelo y consecutivo', async () => {
      for (const q of [
        'juan',
        'JUAN PEREZ',
        'pérez',
        '3001234567',
        '300123',
        'abc123',
        'ABC-123',
        'spark',
        labor.code,
        labor.code.replace('-', '').toLowerCase(),
      ]) {
        assert.deepEqual(await codes(`q=${encodeURIComponent(q)}`), [labor.code], q);
      }
      assert.deepEqual(await codes('q=ana'), [credit.code]);
      assert.deepEqual(await codes('q=zzz'), []);
      assert.deepEqual(await codes('q=juan%20ana'), [], 'todas las palabras deben coincidir');
    });

    it('filtra por estado y por día (hora de Bogotá)', async () => {
      assert.deepEqual(await codes('status=OPEN'), [credit.code]);
      assert.deepEqual(await codes('status=PAID'), [labor.code]);
      assert.deepEqual(await codes(`from=${bogotaDay()}&to=${bogotaDay()}`), [credit.code, labor.code].sort());
      assert.deepEqual(await codes(`from=${bogotaDay(1)}`), []);
      assert.deepEqual(await codes(`to=${bogotaDay(-1)}`), []);
      assert.equal((await find(`from=${bogotaDay(1)}&to=${bogotaDay(-1)}`)).status, 400, 'desde no puede ser posterior a hasta');
    });

    it('pagina y rechaza filtros inválidos', async () => {
      const page = await find('pageSize=1&page=2');
      assert.equal(page.body.total, 2);
      assert.equal(page.body.items.length, 1);
      for (const bad of ['status=BORRADA', 'from=ayer', 'pageSize=999', 'cliente=juan']) assert.equal((await find(bad)).status, 400, bad);
    });
  });

  describe('abonos', () => {
    it('cada abono suma al total pagado; al cubrir el saldo la venta queda pagada', async () => {
      const first = await app.vendedor.request<SaleBody>('POST', `/sales/${credit.id}/payments`, { accountId: nequi, amount: 40000 });
      assert.equal(first.status, 201, JSON.stringify(first.body));
      assert.deepEqual(
        { paid: first.body.paidTotal, balance: first.body.balance, status: first.body.status },
        { paid: 113000, balance: 60000, status: 'OPEN' },
      );

      const last = await app.vendedor.request<SaleBody>('POST', `/sales/${credit.id}/payments`, { accountId: cash, amount: 60000 });
      assert.deepEqual({ paid: last.body.paidTotal, balance: last.body.balance, status: last.body.status }, { paid: 173000, balance: 0, status: 'PAID' });
      assert.deepEqual(
        last.body.payments.map((p) => `${p.account.name}:${p.amount}`),
        ['Efectivo:73000', 'Nequi Arturo:40000', 'Efectivo:60000'],
      );
      assert.equal(
        last.body.payments.reduce((sum, p) => sum + p.amount, 0),
        last.body.paidTotal,
      );
      assert.deepEqual(await codes('status=OPEN'), []);
      const log = await app.prisma.auditLog.findFirst({ where: { entity: 'Sale', entityId: credit.id, action: 'PAYMENT' }, orderBy: { createdAt: 'asc' } });
      assert.equal(log?.userId, app.ids.vendedorId);
    });

    it('rechaza abonos que pasan del saldo, en ventas ya pagadas, en cuentas inactivas, de 0 y en ventas que no existen', async () => {
      const open = await app.vendedor.request<SaleBody>('POST', '/sales', {
        lines: [{ type: 'USED_PART', description: 'bocín usado', quantity: 1, unitPrice: 50000 }],
        payments: [{ accountId: cash, amount: 10000 }],
        customerName: 'luis',
        customerPhone: '3201112233',
      });
      assert.equal(open.status, 201, JSON.stringify(open.body));
      const pay = (body: Record<string, unknown>, id = open.body.id) => app.vendedor.request('POST', `/sales/${id}/payments`, body);

      assert.equal((await pay({ accountId: cash, amount: 40001 })).status, 422);
      assert.equal((await pay({ accountId: cash, amount: 0 })).status, 400);
      assert.equal((await pay({ accountId: 'no-existe', amount: 1000 })).status, 422);
      const off = (await app.request<{ id: string }>('POST', '/sales-config/accounts', { name: 'Cuenta vieja' })).body.id;
      await app.request('PATCH', `/sales-config/accounts/${off}`, { isActive: false });
      assert.equal((await pay({ accountId: off, amount: 1000 })).status, 422);
      assert.equal((await pay({ accountId: cash, amount: 1000 }, credit.id)).status, 422, 'ya estaba pagada');
      assert.equal((await pay({ accountId: cash, amount: 1000 }, 'no-existe')).status, 404);
      assert.equal((await app.vendedor.request<SaleBody>('GET', `/sales/${open.body.id}`)).body.paidTotal, 10000, 'ningún intento fallido cambió lo pagado');
    });

    it('los pagos no se pueden editar ni borrar (la base de datos lo impide)', async () => {
      const payment = await app.prisma.salePayment.findFirstOrThrow({ where: { saleId: credit.id } });
      await assert.rejects(() => app.prisma.salePayment.update({ where: { id: payment.id }, data: { amount: 1 } }));
      await assert.rejects(() => app.prisma.salePayment.delete({ where: { id: payment.id } }));
    });
  });

  describe('anulación (solo administrador)', () => {
    let target: SaleBody;
    before(async () => {
      const res = await app.vendedor.request<SaleBody>('POST', '/sales', {
        lines: [{ type: 'PRODUCT', productId, quantity: 3, unitPrice: 173000 }],
        payments: [{ accountId: cash, amount: 519000 }],
      });
      assert.equal(res.status, 201, JSON.stringify(res.body));
      target = res.body;
    });

    it('el vendedor no puede anular, ni sin sesión', async () => {
      assert.equal((await app.vendedor.request('POST', `/sales/${target.id}/void`, { reason: 'me equivoqué' })).status, 403);
      assert.equal((await app.newClient().request('POST', `/sales/${target.id}/void`, { reason: 'x y z' })).status, 401);
      assert.equal((await app.vendedor.request<SaleBody>('GET', `/sales/${target.id}`)).body.status, 'PAID');
    });

    it('exige un motivo', async () => {
      assert.equal((await app.request('POST', `/sales/${target.id}/void`, {})).status, 400);
      assert.equal((await app.request('POST', `/sales/${target.id}/void`, { reason: '  ' })).status, 400);
    });

    it('devuelve los repuestos al stock (sin tocar los pedidos), deja la venta en el historial y queda auditado', async () => {
      // An open order for the same part: the returned units must NOT be taken as a delivery.
      const order = await app.request<{ id: string; lines: Array<{ id: string }> }>('POST', '/purchase-orders', {
        supplierId: app.ids.supplier,
        lines: [{ productId, quantity: 5 }],
      });
      assert.equal(order.status, 201);
      const before = (await getProduct(app, productId)).stockOnHand;

      const res = await app.request<SaleBody>('POST', `/sales/${target.id}/void`, { reason: 'el cliente devolvió todo' });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.deepEqual(
        { status: res.body.status, reason: res.body.voidReason, paid: res.body.paidTotal, lines: res.body.lines.length },
        { status: 'VOID', reason: 'el cliente devolvió todo', paid: 519000, lines: 1 },
      );

      assert.equal((await getProduct(app, productId)).stockOnHand, before + 3);
      const movement = await app.prisma.stockMovement.findFirstOrThrow({ where: { referenceType: 'SALE_VOID', referenceId: target.id } });
      assert.deepEqual({ type: movement.type, quantity: movement.quantity }, { type: 'ADJUST_IN', quantity: 3 });
      const line = await app.prisma.purchaseOrderLine.findFirstOrThrow({ where: { orderId: order.body.id } });
      assert.equal(line.quantityReceived, 0, 'lo devuelto no cuenta como mercancía recibida');

      const log = await app.prisma.auditLog.findFirstOrThrow({ where: { entity: 'Sale', entityId: target.id, action: 'VOID' } });
      assert.equal(log.userId, app.ids.adminId);
      assert.match(log.changes ?? '', /519000/);
      assert.ok((await codes('status=VOID')).includes(target.code));
    });

    it('no se anula dos veces y una venta anulada no recibe abonos', async () => {
      assert.equal((await app.request('POST', `/sales/${target.id}/void`, { reason: 'otra vez' })).status, 422);
      assert.equal((await app.vendedor.request('POST', `/sales/${target.id}/payments`, { accountId: cash, amount: 1000 })).status, 422);
      assert.equal((await app.request('POST', '/sales/no-existe/void', { reason: 'no existe' })).status, 404);
    });
  });
});
