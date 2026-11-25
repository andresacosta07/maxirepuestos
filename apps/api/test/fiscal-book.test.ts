import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { bogotaDay } from '@maxi/shared';
import { createProduct, move } from './helpers/factories';
import { startTestApp, type TestApp } from './helpers/test-app';

interface BookBody {
  rows: Array<{ day: string; income: number; purchases: number; purchaseDetail: string; balance: number }>;
  totals: { income: number; purchases: number; balance: number };
}

const TODAY = bogotaDay(new Date());
const MONTH = TODAY.slice(0, 7);

describe('libro fiscal', () => {
  let app: TestApp;
  let cash: string;

  before(async () => {
    app = await startTestApp();
    cash = (await app.prisma.paymentAccount.findFirstOrThrow({ where: { name: 'Efectivo' } })).id;
    await app.request('POST', '/cash/setup', { openingDate: TODAY, lunchAmount: 10000, balances: [{ accountId: cash, amount: 5_000_000 }] });
  });
  after(async () => {
    await app.close();
  });

  const book = async () => (await app.request<BookBody>('GET', `/fiscal-book/${MONTH}`)).body;
  const today = (b: BookBody) => b.rows.find((r) => r.day === TODAY);

  it('el producto se marca para el libro al crearlo o editarlo (y no por defecto)', async () => {
    const plain = await createProduct(app, {});
    assert.equal((plain as unknown as { fiscalBook: boolean }).fiscalBook, false);
    const edited = await app.request<{ fiscalBook: boolean }>('PATCH', `/products/${plain.id}`, { fiscalBook: true });
    assert.equal(edited.body.fiscalBook, true);
  });

  it('ingreso = precio real de venta de los productos del libro (no los demás, ni mano de obra, ni ventas anuladas); compras = facturas de mercancía pagadas', async () => {
    const inBook = await createProduct(app, { fiscalBook: true, costGross: 100000 });
    const outOfBook = await createProduct(app, { costGross: 100000 });
    await move(app, inBook.id, 'IN', 5);
    await move(app, outOfBook.id, 'IN', 5);
    const sell = (body: Record<string, unknown>) => app.request<{ id: string }>('POST', '/sales', body);
    const sale = await sell({
      lines: [
        { type: 'PRODUCT', productId: inBook.id, quantity: 2, unitPrice: 250000 },
        { type: 'PRODUCT', productId: outOfBook.id, quantity: 1, unitPrice: 300000 },
        { type: 'USED_PART', description: 'rótula usada', quantity: 1, unitPrice: 50000 },
      ],
      payments: [{ accountId: cash, amount: 850000 }],
    });
    assert.equal(sale.status, 201, JSON.stringify(sale.body));
    const voided = await sell({
      lines: [{ type: 'PRODUCT', productId: inBook.id, quantity: 1, unitPrice: 250000 }],
      payments: [{ accountId: cash, amount: 250000 }],
    });
    await app.request('POST', `/sales/${voided.body.id}/void`, { reason: 'error de digitación' });

    // Changing the product AFTER the sale does not rewrite the book.
    await app.request('PATCH', `/products/${inBook.id}`, { fiscalBook: false });

    const supplier = (await app.prisma.supplier.findFirstOrThrow()).id;
    const invoice = (
      await app.request<{ id: string }>('POST', '/payables', { kind: 'SUPPLIER_INVOICE', description: 'factura 123', supplierId: supplier, amount: 900000 })
    ).body;
    await app.request('POST', `/payables/${invoice.id}/pay`, { accountId: cash, amount: 894520, settle: true });
    // Purchases count the day the invoice is GENERATED, paid or not; a voided invoice does not count.
    const bill = (body: Record<string, unknown>) =>
      app.request<{ id: string }>('POST', '/payables', { kind: 'SUPPLIER_INVOICE', supplierId: supplier, ...body });
    assert.equal((await bill({ description: 'factura 124 sin pagar', amount: 100000 })).status, 201);
    const repeated = (await bill({ description: 'factura repetida', amount: 777000 })).body;
    await app.request('POST', `/payables/${repeated.id}/void`, { reason: 'la cargué dos veces' });
    const rent = (await app.request<{ id: string }>('POST', '/payables', { kind: 'RENT', description: 'arriendo', amount: 1500000 })).body;
    await app.request('POST', `/payables/${rent.id}/pay`, { accountId: cash, amount: 1500000 });

    const b = await book();
    assert.deepEqual(
      { income: today(b)?.income, purchases: today(b)?.purchases, balance: today(b)?.balance },
      { income: 500000, purchases: 994520, balance: -494520 },
    );
    assert.match(today(b)?.purchaseDetail ?? '', /^Compra mercancía · /);
    assert.deepEqual(b.totals, { income: 500000, purchases: 994520, balance: -494520 });
  });

  it('con la FECHA DE LA FACTURA del proveedor, la compra va ese día (aunque se registre otro); se puede corregir y no puede ser futura', async () => {
    const supplier = (await app.prisma.supplier.findFirstOrThrow()).id;
    const before = (await book()).totals.purchases;
    const created = await app.request<{ id: string; invoiceDate: string }>('POST', '/payables', {
      kind: 'SUPPLIER_INVOICE',
      description: 'factura del 15 de enero',
      supplierId: supplier,
      amount: 320000,
      invoiceDate: '2026-01-15',
    });
    assert.equal(created.body.invoiceDate, '2026-01-15');
    const january = (await app.request<BookBody>('GET', '/fiscal-book/2026-01')).body;
    assert.equal(january.rows.find((r) => r.day === '2026-01-15')?.purchases, 320000);
    assert.equal((await book()).totals.purchases, before, 'no se cuenta el día en que se registró');

    const moved = await app.request<{ invoiceDate: string | null }>('PATCH', `/payables/${created.body.id}`, { invoiceDate: null });
    assert.equal(moved.body.invoiceDate, null);
    assert.equal((await book()).totals.purchases, before + 320000, 'sin fecha vuelve al día en que se registró');

    const future = await app.request('POST', '/payables', {
      kind: 'SUPPLIER_INVOICE',
      description: 'futura',
      supplierId: supplier,
      amount: 1000,
      invoiceDate: '2099-01-01',
    });
    assert.equal(future.status, 422);
    const rent = await app.request('POST', '/payables', { kind: 'RENT', description: 'arriendo', amount: 1000, invoiceDate: '2026-01-01' });
    assert.equal(rent.status, 400, 'solo las facturas de proveedor llevan fecha de factura');
  });

  it('se descarga en Excel; solo el administrador; mes inválido rechazado', async () => {
    const file = await app.download(`/fiscal-book/${MONTH}/export.xlsx`);
    assert.equal(file.status, 200);
    assert.match(file.headers.get('content-disposition') ?? '', /libro-fiscal-/);
    assert.equal((await app.vendedor.request('GET', `/fiscal-book/${MONTH}`)).status, 403);
    assert.equal((await app.request('GET', '/fiscal-book/2026-13')).status, 400);
  });
});
