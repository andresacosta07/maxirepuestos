import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import ExcelJS from 'exceljs';
import { createProduct, move } from './helpers/factories';
import { startTestApp, type TestApp } from './helpers/test-app';

interface Change {
  sku: string;
  changes: Array<{ label: string; before: string; after: string }>;
  salePrice: { before: number; after: number } | null;
  unitsRevalued: number;
}
interface Preview {
  totalRows: number;
  validCount: number;
  updateCount: number;
  unchangedCount: number;
  stockDiffCount: number;
  errorCount: number;
  ignoredColumns: string[];
  changes: Change[];
  errors: Array<{ row: number; messages: string[] }>;
}
interface Result {
  updatedCount: number;
  unchangedCount: number;
  errorCount: number;
}

/**
 * Descargar el inventario a Excel, editarlo y volver a subirlo (2026-12-12, decisión del usuario): el SKU identifica cada producto,
 * solo se guarda lo que cambió y nunca cambian la categoría, el stock (sin permiso) ni el estado.
 */
describe('editar productos por Excel', () => {
  let app: TestApp;
  const ids: Record<'own' | 'plain' | 'off', string> = { own: '', plain: '', off: '' };
  const skus: Record<string, string> = {};

  before(async () => {
    app = await startTestApp();
    const own = await createProduct(app, { supplierId: app.ids.supplier, marginPct: 0.5, locationIds: [app.ids.location] });
    const plain = await createProduct(app);
    const off = await createProduct(app);
    // De otra categoría: no entra al Excel de FILTROS.
    await createProduct(app, { categoryId: app.ids.amortiguador, positionId: app.ids.position });
    await move(app, own.id, 'IN', 3);
    assert.equal((await app.request('PATCH', `/products/${off.id}`, { isActive: false })).status, 200);
    Object.assign(ids, { own: own.id, plain: plain.id, off: off.id });
    for (const p of [own, plain, off]) skus[p.id] = p.sku;
  });
  after(async () => {
    await app.close();
  });

  const download = async () => {
    const res = await app.download(`/imports/edit.xlsx?categoryId=${app.ids.filtro}&includeInactive=true`);
    assert.equal(res.status, 200);
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(Buffer.from(res.bytes) as unknown as ArrayBuffer);
    return book;
  };
  const bytes = async (book: ExcelJS.Workbook) => new Uint8Array(await book.xlsx.writeBuffer());
  /** Escribe en la fila del SKU el valor de una columna (por su encabezado). */
  const setCell = (book: ExcelJS.Workbook, sku: string, header: string, value: ExcelJS.CellValue) => {
    const sheet = book.getWorksheet('Productos') as ExcelJS.Worksheet;
    let column = 0;
    sheet.getRow(1).eachCell((cell, c) => {
      if (String(cell.value).replace(' *', '') === header) column = c;
    });
    for (let r = 2; r <= sheet.rowCount; r++) if (sheet.getRow(r).getCell(1).value === sku) sheet.getRow(r).getCell(column).value = value;
  };

  it('descarga los productos del filtro en la plantilla, con lo que tienen hoy', async () => {
    const sheet = (await download()).getWorksheet('Productos') as ExcelJS.Worksheet;
    const headers = (sheet.getRow(1).values as unknown[]).filter(Boolean).map((h) => String(h).replace(' *', ''));
    assert.ok(headers.includes('PRECIO DE VENTA ACTUAL (informativo)'));
    const withSku = Array.from({ length: sheet.rowCount - 1 }, (_, i) => sheet.getRow(i + 2).getCell(1).value).filter(Boolean);
    assert.equal(withSku.length, 3, 'los 3 de FILTROS');
    const row = (sku: string) => {
      for (let r = 2; r <= sheet.rowCount; r++) if (sheet.getRow(r).getCell(1).value === sku) return sheet.getRow(r);
      throw new Error(sku);
    };
    const own = row(skus[ids.own] as string);
    const cell = (header: string) => own.getCell(headers.indexOf(header) + 1).value;
    assert.equal(cell('PRECIO BRUTO'), 100000);
    assert.equal(cell('UTILIDAD %'), 0.5);
    assert.equal(cell('CANTIDAD'), 3);
    assert.equal(cell('LIBRO FISCAL'), 'NO');
  });

  it('subirlo sin tocar nada no cambia nada (ni avisa columnas ignoradas)', async () => {
    const res = await app.upload<Preview>('/imports/preview', await bytes(await download()));
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual([res.body.errorCount, res.body.updateCount, res.body.unchangedCount, res.body.validCount], [0, 0, 3, 0]);
    assert.deepEqual(res.body.ignoredColumns, []);
    assert.equal(res.body.stockDiffCount, 0);
  });

  it('cambiar el precio bruto: la vista previa dice qué cambia y solo se guarda ese producto', async () => {
    const book = await download();
    setCell(book, skus[ids.own] as string, 'PRECIO BRUTO', 120000);
    const file = await bytes(book);
    const preview = (await app.upload<Preview>('/imports/preview', file)).body;
    assert.deepEqual([preview.updateCount, preview.unchangedCount], [1, 2]);
    const change = preview.changes[0] as Change;
    assert.equal(change.sku, skus[ids.own]);
    assert.deepEqual(
      change.changes.map((c) => c.label),
      ['Precio bruto'],
    );
    assert.ok(change.salePrice && change.salePrice.after > change.salePrice.before);
    assert.equal(change.unitsRevalued, 3);

    const auditBefore = await app.prisma.auditLog.count({ where: { entity: 'Product' } });
    const result = (await app.upload<Result>('/imports/confirm', file)).body;
    assert.deepEqual([result.updatedCount, result.unchangedCount, result.errorCount], [1, 2, 0]);
    const own = await app.prisma.product.findUniqueOrThrow({ where: { id: ids.own } });
    assert.deepEqual([own.costGross, own.marginPct, own.stockOnHand], [120000, 0.5, 3]);
    // Solo el producto que cambió deja auditoría; los lotes en stock quedan con el costo corregido.
    assert.equal(await app.prisma.auditLog.count({ where: { entity: 'Product' } }), auditBefore + 1);
    const lots = await app.prisma.stockLot.findMany({ where: { productId: ids.own, quantityLeft: { gt: 0 } } });
    assert.ok(lots.every((l) => l.costGross === 120000));
  });

  it('nunca reactiva un producto desactivado ni cambia el stock sin permiso', async () => {
    const book = await download();
    setCell(book, skus[ids.off] as string, 'PRECIO BRUTO', 90000);
    setCell(book, skus[ids.plain] as string, 'CANTIDAD', 7);
    const file = await bytes(book);
    const preview = (await app.upload<Preview>('/imports/preview', file)).body;
    assert.equal(preview.stockDiffCount, 1);
    assert.equal((await app.upload<Result>('/imports/confirm', file)).body.updatedCount, 1);
    const off = await app.prisma.product.findUniqueOrThrow({ where: { id: ids.off } });
    assert.deepEqual([off.costGross, off.isActive], [90000, false]);
    assert.equal((await app.prisma.product.findUniqueOrThrow({ where: { id: ids.plain } })).stockOnHand, 0);
  });

  it('borrar la UTILIDAD % propia hace que siga la configuración', async () => {
    const book = await download();
    setCell(book, skus[ids.own] as string, 'UTILIDAD %', null);
    const preview = (await app.upload<Preview>('/imports/preview', await bytes(book))).body;
    assert.deepEqual(preview.changes[0]?.changes, [{ label: 'Utilidad propia', before: '50 %', after: 'La de la configuración' }]);
    await app.upload<Result>('/imports/confirm', await bytes(book));
    assert.equal((await app.prisma.product.findUniqueOrThrow({ where: { id: ids.own } })).marginPct, null);
  });

  it('el SKU de otra categoría en el archivo es un error de la fila (la categoría no se cambia por Excel)', async () => {
    const book = await download();
    setCell(book, skus[ids.plain] as string, 'CATEGORÍA', 'AMORTIGUADORES');
    const preview = (await app.upload<Preview>('/imports/preview', await bytes(book))).body;
    assert.equal(preview.errorCount, 1);
    assert.match(preview.errors[0]?.messages.join(' ') ?? '', /otra categoría/);
  });
});
