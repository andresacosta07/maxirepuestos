import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { buildReceipt, type SaleDetail } from '@maxi/shared';
import { createProduct, move } from './helpers/factories';
import { startTestApp, type TestApp } from './helpers/test-app';
import { buildReceiptPdf } from '../src/sales/receipt-pdf';

interface SaleBody {
  id: string;
  code: string;
}

const text = (bytes: Uint8Array): string => Buffer.from(bytes).toString('latin1');

describe('comprobante de venta en PDF', () => {
  let app: TestApp;
  let sale: SaleBody;

  before(async () => {
    app = await startTestApp();
    const cash = (await app.prisma.paymentAccount.findFirstOrThrow({ where: { name: 'Efectivo' } })).id;
    await app.request('POST', '/sales-config/mechanics', { name: 'Carlos' });
    const product = await createProduct(app, { costGross: 100000 });
    await move(app, product.id, 'IN', 5);
    const res = await app.vendedor.request<SaleBody>('POST', '/sales', {
      lines: [
        { type: 'PRODUCT', productId: product.id, quantity: 1, unitPrice: 173000 },
        { type: 'LABOR', description: 'cambio de amortiguadores', unitPrice: 500000 },
      ],
      payments: [{ accountId: cash, amount: 400000 }],
      customerName: 'juan pérez',
      customerPhone: '3001234567',
      vehiclePlate: 'ABC123',
      vehicleModel: 'spark gt 2015',
      notes: 'garantía de 30 días',
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    sale = res.body;
  });
  after(async () => {
    await app.close();
  });

  it('el vendedor y el administrador descargan un PDF válido con el consecutivo en el nombre', async () => {
    for (const client of [app.vendedor, app]) {
      const res = await client.download(`/sales/${sale.id}/receipt.pdf`);
      assert.equal(res.status, 200);
      assert.equal(res.contentType, 'application/pdf');
      assert.equal(res.disposition, `inline; filename="comprobante-${sale.code}.pdf"`);
      assert.equal(text(res.bytes).slice(0, 5), '%PDF-');
      assert.ok(res.bytes.length > 3000, 'trae el diseño completo');
    }
    const download = await app.vendedor.download(`/sales/${sale.id}/receipt.pdf?download=1`);
    assert.match(download.disposition, /^attachment; filename=/);
  });

  it('exige sesión y una venta que exista', async () => {
    assert.equal((await app.newClient().download(`/sales/${sale.id}/receipt.pdf`)).status, 401);
    assert.equal((await app.vendedor.download('/sales/no-existe/receipt.pdf')).status, 404);
    // B-9: la consulta se valida con Zod: un valor raro o un parámetro desconocido se rechazan.
    assert.equal((await app.vendedor.download(`/sales/${sale.id}/receipt.pdf?download=si`)).status, 400);
    assert.equal((await app.vendedor.download(`/sales/${sale.id}/receipt.pdf?otro=1`)).status, 400);
  });

  it('se genera al momento y NO guarda nada: ni filas nuevas ni auditoría', async () => {
    const count = async () => ({
      sales: await app.prisma.sale.count(),
      payments: await app.prisma.salePayment.count(),
      lines: await app.prisma.saleLine.count(),
      audit: await app.prisma.auditLog.count(),
      movements: await app.prisma.stockMovement.count(),
    });
    const before = await count();
    await app.vendedor.download(`/sales/${sale.id}/receipt.pdf`);
    await app.vendedor.download(`/sales/${sale.id}/receipt.pdf?download=1`);
    assert.deepEqual(await count(), before);
  });

  it('el repuesto se nombra por categoría y aplicación, con marca y referencia debajo (2026-12-01)', async () => {
    const detail = await app.vendedor.request<SaleDetail>('GET', `/sales/${sale.id}`);
    const [part, labor] = detail.body.lines;
    assert.ok(part && labor);
    const category = await app.prisma.category.findUniqueOrThrow({ where: { id: app.ids.filtro }, select: { name: true } });
    const brand = await app.prisma.brand.findUniqueOrThrow({ where: { id: app.ids.brand }, select: { name: true } });
    assert.equal(part.name, `${category.name} · CHEVROLET SPARK`);
    assert.match(part.detail ?? '', new RegExp(`^${brand.name} REF-\\d+$`));
    // La descripción guardada en la venta no cambia (las líneas son solo inserción).
    assert.match(part.description, new RegExp(`^${brand.name} REF-\\d+$`));
    assert.deepEqual([labor.name, labor.detail], ['CAMBIO DE AMORTIGUADORES', null]);
    const rows = buildReceipt(detail.body).rows;
    assert.deepEqual(
      rows.map((r) => [r.description, r.detail]),
      [
        [part.name, part.detail],
        ['CAMBIO DE AMORTIGUADORES', null],
      ],
    );
  });

  it('el PDF sin comprimir trae lo del cliente y nunca el reparto con el mecánico ni costos', async () => {
    const detail = await app.vendedor.request<Parameters<typeof buildReceipt>[0]>('GET', `/sales/${sale.id}`);
    const model = buildReceipt(detail.body);
    assert.deepEqual(
      model.balanceRows.map((r) => r.label),
      ['Abonado', 'Saldo pendiente'],
    );
    assert.equal(model.notes, 'garantía de 30 días');
    assert.doesNotMatch(JSON.stringify(model), /mecánico|mechanic|cost|utilidad/i);

    // Page count: one A5 page for a short sale; many lines run onto a second page.
    const pages = (bytes: Uint8Array) => (text(bytes).match(/\/Type \/Page\b/g) ?? []).length;
    assert.equal(pages(await buildReceiptPdf(model, null)), 1);
    const long = {
      ...model,
      rows: Array.from({ length: 30 }, (_, i) => ({
        quantity: '1',
        description: `REPUESTO NÚMERO ${i + 1}`,
        detail: i % 2 === 0 ? `MARCA REF-${i + 1} · DELANTERA IZQ/DER` : null,
        unitPrice: '$ 10.000',
        total: '$ 10.000',
      })),
    };
    assert.ok(pages(await buildReceiptPdf(long, null)) >= 2);
  });

  it('una venta anulada también genera su comprobante', async () => {
    const res = await app.request('POST', `/sales/${sale.id}/void`, { reason: 'prueba del comprobante' });
    assert.equal(res.status, 200);
    const pdf = await app.vendedor.download(`/sales/${sale.id}/receipt.pdf`);
    assert.equal(pdf.status, 200);
    assert.equal(text(pdf.bytes).slice(0, 5), '%PDF-');
  });
});
