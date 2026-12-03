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
  laborTotal: number;
  mechanicTotal: number;
  shopLaborTotal: number;
  mechanic: { id: string; name: string } | null;
  customerName: string | null;
  customerPhone: string | null;
  vehiclePlate: string | null;
  vehicleModel: string | null;
  lines: Array<{ type: string; productId: string | null; description: string; quantity: number; unitPrice: number; lineTotal: number; mechanicShare: number }>;
  payments: Array<{ amount: number; account: { name: string } }>;
}

interface Mechanic {
  id: string;
  name: string;
  isActive: boolean;
  isDefault: boolean;
}

const customer = { customerName: 'juan pérez', customerPhone: '300 123 4567', vehiclePlate: 'abc-123', vehicleModel: 'spark gt 2015' };

describe('ventas', () => {
  let app: TestApp;
  let cash: string;
  let nequi: string;
  let mechanicId: string;

  before(async () => {
    app = await startTestApp();
    cash = (await app.prisma.paymentAccount.findFirstOrThrow({ where: { name: 'Efectivo' } })).id;
    nequi = (await app.prisma.paymentAccount.findFirstOrThrow({ where: { name: 'Nequi Andres' } })).id;
    mechanicId = (await app.request<Mechanic>('POST', '/sales-config/mechanics', { name: 'Carlos Mecánico' })).body.id;
  });
  after(async () => {
    await app.close();
  });

  /** A part (cost with VAT 119.000, list price 173.000) with `stock` units. */
  const part = async (stock = 5, overrides: Record<string, unknown> = {}) => {
    const product = await createProduct(app, { costGross: 100000, ...overrides });
    if (stock > 0) await move(app, product.id, 'IN', stock);
    return product;
  };
  const sell = (body: Record<string, unknown>, client = app.vendedor) => client.request<SaleBody>('POST', '/sales', body);
  const salesCount = () => app.prisma.sale.count();

  describe('configuración', () => {
    it('las 5 cuentas del taller ya existen y el efectivo no se puede desactivar', async () => {
      const res = await app.request<Array<{ id: string; name: string; kind: string }>>('GET', '/sales-config/accounts');
      assert.deepEqual(
        res.body.map((a) => a.name),
        ['Efectivo', 'Cuenta Juan', 'Nequi Andres', 'Nequi Arturo', 'Mercado Libre'],
      );
      assert.equal(res.body[0]?.kind, 'CASH');
      assert.equal((await app.request('PATCH', `/sales-config/accounts/${cash}`, { isActive: false })).status, 422);
      assert.equal((await app.request('PATCH', `/sales-config/accounts/${nequi}`, { name: 'Nequi Andrés' })).status, 200);
      await app.request('PATCH', `/sales-config/accounts/${nequi}`, { name: 'Nequi Andres' });
      assert.equal((await app.request('POST', '/sales-config/accounts', { name: 'nequi andres' })).status, 409);
    });

    it('el primer mecánico queda predeterminado; se puede cambiar el predeterminado y si se desactiva otro toma su lugar', async () => {
      const first = (await app.request<Mechanic[]>('GET', '/sales-config/mechanics')).body.find((m) => m.id === mechanicId);
      assert.equal(first?.isDefault, true);

      const second = await app.request<Mechanic>('POST', '/sales-config/mechanics', { name: 'Pedro' });
      assert.equal(second.body.isDefault, false);
      await app.request('PATCH', `/sales-config/mechanics/${second.body.id}`, { isDefault: true });
      let list = (await app.request<Mechanic[]>('GET', '/sales-config/mechanics')).body;
      assert.deepEqual(
        list.filter((m) => m.isDefault).map((m) => m.name),
        ['Pedro'],
      );

      await app.request('PATCH', `/sales-config/mechanics/${second.body.id}`, { isActive: false });
      list = (await app.request<Mechanic[]>('GET', '/sales-config/mechanics')).body;
      assert.deepEqual(
        list.filter((m) => m.isDefault).map((m) => m.name),
        ['Carlos Mecánico'],
        'otro activo toma el lugar',
      );
      assert.equal((await app.request('PATCH', `/sales-config/mechanics/${second.body.id}`, { isDefault: true })).status, 422);
      assert.equal((await app.request('POST', '/sales-config/mechanics', { name: 'PEDRO' })).status, 409);
    });

    it('el vendedor lee las opciones de venta pero no la configuración', async () => {
      const options = await app.vendedor.request<{ mechanics: Mechanic[]; accounts: unknown[]; mechanicShare: number }>('GET', '/sales/options');
      assert.equal(options.status, 200);
      assert.equal(options.body.accounts.length, 5);
      assert.equal(options.body.mechanicShare, 0.5);
      assert.deepEqual(
        options.body.mechanics.map((m) => m.name),
        ['Carlos Mecánico'],
        'solo los mecánicos activos',
      );
      for (const path of ['/sales-config/mechanics', '/sales-config/accounts']) assert.equal((await app.vendedor.request('GET', path)).status, 403, path);
      assert.equal((await app.vendedor.request('POST', '/sales-config/mechanics', { name: 'Intruso' })).status, 403);
      assert.equal((await app.newClient().request('GET', '/sales/options')).status, 401);
    });
  });

  describe('solo repuestos', () => {
    it('descuenta el stock con un movimiento de salida, queda pagada y no muestra costos', async () => {
      const product = await part(5);
      const res = await sell({
        lines: [{ type: 'PRODUCT', productId: product.id, quantity: 2, unitPrice: 173000 }],
        payments: [{ accountId: cash, amount: 346000 }],
      });
      assert.equal(res.status, 201, JSON.stringify(res.body));
      assert.match(res.body.code, /^VEN-\d{6}$/);
      assert.deepEqual(
        { status: res.body.status, total: res.body.total, paidTotal: res.body.paidTotal, balance: res.body.balance },
        { status: 'PAID', total: 346000, paidTotal: 346000, balance: 0 },
      );
      assert.equal(res.body.mechanic, null);
      assert.equal(res.body.lines[0]?.productId, product.id);
      assert.doesNotMatch(JSON.stringify(res.body), /unitCost|listPrice|costWithIva|costGross|profit/i);

      assert.equal((await getProduct(app, product.id)).stockOnHand, 3);
      const movement = await app.prisma.stockMovement.findFirstOrThrow({ where: { productId: product.id, type: 'OUT' } });
      assert.deepEqual(
        { quantity: movement.quantity, referenceType: movement.referenceType, referenceId: movement.referenceId },
        { quantity: 2, referenceType: 'SALE', referenceId: res.body.id },
      );
    });

    it('los consecutivos suben de uno en uno', async () => {
      const product = await part(10);
      const body = { lines: [{ type: 'PRODUCT', productId: product.id, quantity: 1, unitPrice: 173000 }], payments: [{ accountId: cash, amount: 173000 }] };
      const a = await sell(body);
      const b = await sell(body);
      assert.equal(Number(b.body.code.slice(4)), Number(a.body.code.slice(4)) + 1);
    });

    it('sin stock suficiente no vende y no deja nada a medias (ni stock ni consecutivo)', async () => {
      const enough = await part(5);
      const short = await part(1);
      const before = await salesCount();
      const res = await sell({
        lines: [
          { type: 'PRODUCT', productId: enough.id, quantity: 2, unitPrice: 173000 },
          { type: 'PRODUCT', productId: short.id, quantity: 3, unitPrice: 173000 },
        ],
        payments: [{ accountId: cash, amount: 865000 }],
      });
      assert.equal(res.status, 422);
      assert.match(JSON.stringify(res.body), /No hay suficiente stock/);
      assert.equal(await salesCount(), before);
      assert.equal((await getProduct(app, enough.id)).stockOnHand, 5, 'el primer repuesto no se descuenta');
    });

    it('un repuesto desactivado o inexistente se rechaza', async () => {
      const hidden = await part(3);
      await app.request('PATCH', `/products/${hidden.id}`, { isActive: false });
      assert.equal((await sell({ lines: [{ type: 'PRODUCT', productId: hidden.id, quantity: 1, unitPrice: 173000 }], payments: [], ...customer })).status, 422);
      assert.equal((await sell({ lines: [{ type: 'PRODUCT', productId: 'no-existe', quantity: 1, unitPrice: 1000 }], payments: [], ...customer })).status, 422);
    });
  });

  describe('precio del vendedor', () => {
    it('puede vender por encima del precio y hasta el costo (utilidad cero), pero no por debajo', async () => {
      const product = await part(10);
      const line = (unitPrice: number) => ({
        lines: [{ type: 'PRODUCT', productId: product.id, quantity: 1, unitPrice }],
        payments: [{ accountId: cash, amount: unitPrice }],
      });
      assert.equal((await sell(line(200000))).status, 201);
      assert.equal((await sell(line(119000))).status, 201);
      const below = await sell(line(118999));
      assert.equal(below.status, 422);
      assert.match(JSON.stringify(below.body), /por debajo del mínimo permitido/);
      assert.doesNotMatch(JSON.stringify(below.body), /119/, 'el mensaje no revela el costo');
    });

    it('un producto sin costo registrado no lo vende el vendedor (podría venderlo a $0); el administrador sí (B-6)', async () => {
      const product = await part(5);
      await app.prisma.product.update({ where: { id: product.id }, data: { costWithIva: null } }); // como un producto viejo
      const body = (unitPrice: number) => ({
        lines: [{ type: 'PRODUCT', productId: product.id, quantity: 1, unitPrice }],
        payments: [{ accountId: cash, amount: unitPrice }],
      });
      const bySeller = await sell(body(1000));
      assert.equal(bySeller.status, 422);
      assert.match(JSON.stringify(bySeller.body), /no tiene costo registrado/);
      const check = await app.vendedor.request<{ allowed: boolean }>('POST', '/sales/price-check', { productId: product.id, unitPrice: 1000 });
      assert.equal(check.body.allowed, false, 'la verificación en vivo ya se lo avisa');
      assert.equal((await sell(body(1000), app)).status, 201, 'el administrador sí');
    });

    it('el administrador sí puede vender por debajo del costo', async () => {
      const product = await part(2);
      const res = await sell(
        { lines: [{ type: 'PRODUCT', productId: product.id, quantity: 1, unitPrice: 50000 }], payments: [{ accountId: cash, amount: 50000 }] },
        app,
      );
      assert.equal(res.status, 201);
    });

    it('la verificación de precio devuelve la utilidad en vivo', async () => {
      const product = await part(2);
      const ok = await app.vendedor.request<{ listPrice: number; profitAmount: number; profitPct: number; allowed: boolean }>('POST', '/sales/price-check', {
        productId: product.id,
        unitPrice: 150000,
      });
      assert.deepEqual(
        { listPrice: ok.body.listPrice, profitAmount: ok.body.profitAmount, allowed: ok.body.allowed },
        { listPrice: 173000, profitAmount: 31000, allowed: true },
      );
      assert.ok(Math.abs(ok.body.profitPct - 31000 / 119000) < 1e-9);
      const loss = await app.vendedor.request<{ profitAmount: number; allowed: boolean }>('POST', '/sales/price-check', {
        productId: product.id,
        unitPrice: 100000,
      });
      assert.deepEqual({ profitAmount: loss.body.profitAmount, allowed: loss.body.allowed }, { profitAmount: -19000, allowed: false });
      const admin = await app.request<{ allowed: boolean }>('POST', '/sales/price-check', { productId: product.id, unitPrice: 100000 });
      assert.equal(admin.body.allowed, true);
    });

    it('el desglose del costo (bruto, descuento, neto, IVA) solo le llega al administrador, nunca al vendedor', async () => {
      const product = await part(2);
      const asAdmin = await app.request<{ costBreakdown?: { gross: number; net: number; withIva: number } }>('POST', '/sales/price-check', {
        productId: product.id,
        unitPrice: 150000,
      });
      assert.equal(asAdmin.body.costBreakdown?.withIva, 119000);
      assert.ok((asAdmin.body.costBreakdown?.gross ?? 0) > 0);
      const asSeller = await app.vendedor.request<Record<string, unknown>>('POST', '/sales/price-check', { productId: product.id, unitPrice: 150000 });
      assert.equal('costBreakdown' in asSeller.body, false);
      assert.doesNotMatch(JSON.stringify(asSeller.body), /costBreakdown|gross|discount|net/);
    });
  });

  describe('mano de obra y repuestos de segunda', () => {
    it('500.000 de mano de obra: 250.000 para el mecánico y 250.000 para el taller', async () => {
      const res = await sell({
        lines: [{ type: 'LABOR', description: 'cambio de amortiguadores', unitPrice: 500000 }],
        payments: [{ accountId: nequi, amount: 500000 }],
        ...customer,
      });
      assert.equal(res.status, 201, JSON.stringify(res.body));
      assert.deepEqual(
        { labor: res.body.laborTotal, mechanic: res.body.mechanicTotal, shop: res.body.shopLaborTotal },
        { labor: 500000, mechanic: 250000, shop: 250000 },
      );
      assert.equal(res.body.mechanic?.id, mechanicId, 'usa el mecánico predeterminado');
      assert.equal(res.body.lines[0]?.mechanicShare, 250000);
      assert.equal(res.body.lines[0]?.description, 'CAMBIO DE AMORTIGUADORES');
      assert.deepEqual(
        { name: res.body.customerName, phone: res.body.customerPhone, plate: res.body.vehiclePlate, model: res.body.vehicleModel },
        { name: 'JUAN PÉREZ', phone: '3001234567', plate: 'ABC123', model: 'SPARK GT 2015' },
      );
    });

    it('la mano de obra exige los datos del cliente y del vehículo', async () => {
      const before = await salesCount();
      const res = await sell({ lines: [{ type: 'LABOR', description: 'alineación', unitPrice: 80000 }], payments: [{ accountId: cash, amount: 80000 }] });
      assert.equal(res.status, 400);
      assert.equal(await salesCount(), before);
    });

    it('sin mecánico disponible no se puede cobrar mano de obra', async () => {
      const lonely = await startTestApp();
      try {
        const cashId = (await lonely.prisma.paymentAccount.findFirstOrThrow({ where: { name: 'Efectivo' } })).id;
        const res = await lonely.request('POST', '/sales', {
          lines: [{ type: 'LABOR', description: 'revisión', unitPrice: 50000 }],
          payments: [{ accountId: cashId, amount: 50000 }],
          ...customer,
        });
        assert.equal(res.status, 422);
        assert.match(JSON.stringify(res.body), /Mecánicos/);
      } finally {
        await lonely.close();
      }
    });

    it('un repuesto de segunda no toca el inventario, es 100 % del taller y no necesita cliente si se paga completo', async () => {
      const res = await sell({
        lines: [{ type: 'USED_PART', description: 'amortiguador usado spark', quantity: 2, unitPrice: 60000 }],
        payments: [{ accountId: cash, amount: 120000 }],
      });
      assert.equal(res.status, 201, JSON.stringify(res.body));
      assert.deepEqual(
        { mechanic: res.body.mechanicTotal, productId: res.body.lines[0]?.productId, desc: res.body.lines[0]?.description },
        { mechanic: 0, productId: null, desc: 'AMORTIGUADOR USADO SPARK' },
      );
    });

    it('una venta combinada: repuesto + de segunda + mano de obra, pagada con dos cuentas', async () => {
      const product = await part(4);
      const res = await sell({
        lines: [
          { type: 'PRODUCT', productId: product.id, quantity: 1, unitPrice: 173000 },
          { type: 'USED_PART', description: 'rótula usada', quantity: 1, unitPrice: 27000 },
          { type: 'LABOR', description: 'montaje', unitPrice: 100000 },
        ],
        payments: [
          { accountId: cash, amount: 200000 },
          { accountId: nequi, amount: 100000 },
        ],
        ...customer,
      });
      assert.equal(res.status, 201, JSON.stringify(res.body));
      assert.deepEqual(
        { total: res.body.total, paid: res.body.paidTotal, status: res.body.status, mechanic: res.body.mechanicTotal },
        { total: 300000, paid: 300000, status: 'PAID', mechanic: 50000 },
      );
      assert.deepEqual(res.body.payments.map((p) => p.account.name).sort(), ['Efectivo', 'Nequi Andres']);
    });
  });

  describe('crédito y abonos', () => {
    it('con pago parcial la venta queda abierta con su saldo y exige nombre y teléfono', async () => {
      const product = await part(3);
      const line = { type: 'PRODUCT', productId: product.id, quantity: 1, unitPrice: 173000 };
      assert.equal((await sell({ lines: [line], payments: [{ accountId: cash, amount: 73000 }] })).status, 400, 'sin datos del cliente');
      const res = await sell({ lines: [line], payments: [{ accountId: cash, amount: 73000 }], customerName: 'ana', customerPhone: '3001234567' });
      assert.equal(res.status, 201, JSON.stringify(res.body));
      assert.deepEqual({ status: res.body.status, paid: res.body.paidTotal, balance: res.body.balance }, { status: 'OPEN', paid: 73000, balance: 100000 });
      assert.equal((await getProduct(app, product.id)).stockOnHand, 2, 'el stock sale al vender, no al cobrar');
    });

    it('una venta sin ningún pago también es crédito', async () => {
      const product = await part(3);
      const res = await sell({
        lines: [{ type: 'PRODUCT', productId: product.id, quantity: 1, unitPrice: 173000 }],
        payments: [],
        customerName: 'ana',
        customerPhone: '3001234567',
      });
      assert.equal(res.status, 201);
      assert.deepEqual(
        { status: res.body.status, balance: res.body.balance, payments: res.body.payments.length },
        { status: 'OPEN', balance: 173000, payments: 0 },
      );
    });

    it('los pagos no pueden superar el total y las cuentas deben existir y estar activas', async () => {
      const product = await part(5);
      const line = { type: 'PRODUCT', productId: product.id, quantity: 1, unitPrice: 173000 };
      assert.equal((await sell({ lines: [line], payments: [{ accountId: cash, amount: 173001 }] })).status, 400);
      assert.equal((await sell({ lines: [line], payments: [{ accountId: 'no-existe', amount: 173000 }] })).status, 422);
      const off = (await app.request<{ id: string }>('POST', '/sales-config/accounts', { name: 'Cuenta vieja' })).body.id;
      await app.request('PATCH', `/sales-config/accounts/${off}`, { isActive: false });
      assert.equal((await sell({ lines: [line], payments: [{ accountId: off, amount: 173000 }] })).status, 422);
      assert.equal((await getProduct(app, product.id)).stockOnHand, 5, 'ninguna de esas ventas descontó stock');
    });
  });

  describe('lectura, auditoría y reglas de la base de datos', () => {
    it('se lee una venta por id, queda en la auditoría y sin sesión no se ve', async () => {
      const created = await sell({
        lines: [{ type: 'USED_PART', description: 'bocín usado', quantity: 1, unitPrice: 15000 }],
        payments: [{ accountId: cash, amount: 15000 }],
      });
      const read = await app.vendedor.request<SaleBody>('GET', `/sales/${created.body.id}`);
      assert.equal(read.status, 200);
      assert.equal(read.body.code, created.body.code);
      assert.equal((await app.vendedor.request('GET', '/sales/no-existe')).status, 404);
      assert.equal((await app.newClient().request('GET', `/sales/${created.body.id}`)).status, 401);
      const log = await app.prisma.auditLog.findFirst({ where: { entity: 'Sale', entityId: created.body.id, action: 'CREATE' } });
      assert.equal(log?.userId, app.ids.vendedorId);
    });

    it('rechaza campos desconocidos', async () => {
      assert.equal(
        (await sell({ lines: [{ type: 'USED_PART', description: 'x', quantity: 1, unitPrice: 1000 }], payments: [], total: 1, ...customer })).status,
        400,
      );
    });

    it('los pagos y las líneas no se editan ni se borran, y una venta no se borra', async () => {
      const created = await sell({
        lines: [{ type: 'USED_PART', description: 'resorte usado', quantity: 1, unitPrice: 20000 }],
        payments: [{ accountId: cash, amount: 20000 }],
      });
      const payment = await app.prisma.salePayment.findFirstOrThrow({ where: { saleId: created.body.id } });
      const line = await app.prisma.saleLine.findFirstOrThrow({ where: { saleId: created.body.id } });
      await assert.rejects(() => app.prisma.salePayment.update({ where: { id: payment.id }, data: { amount: 1 } }));
      await assert.rejects(() => app.prisma.salePayment.delete({ where: { id: payment.id } }));
      await assert.rejects(() => app.prisma.saleLine.update({ where: { id: line.id }, data: { unitPrice: 1 } }));
      await assert.rejects(() => app.prisma.saleLine.delete({ where: { id: line.id } }));
      await assert.rejects(() => app.prisma.sale.delete({ where: { id: created.body.id } }));
      await assert.rejects(() => app.prisma.sale.update({ where: { id: created.body.id }, data: { paidTotal: 20001 } }), 'lo pagado no puede superar el total');
    });
  });
});
