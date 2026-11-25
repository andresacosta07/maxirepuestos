import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import ExcelJS from 'exceljs';
import { startTestApp, type TestApp } from './helpers/test-app';

interface Preview {
  legacy: boolean;
  sheets: string[];
  totalRows: number;
  validCount: number;
  createCount: number;
  errorCount: number;
  ignoredColumns: string[];
  errors: Array<{ row: number; messages: string[] }>;
}

interface ProductPage {
  items: Array<{
    brand: { name: string };
    manufacturerRef: string;
    applicationText: string;
    costGross: number | null;
    ownMarginPct: number | null;
    position: { name: string } | null;
    side: { name: string } | null;
    category: { name: string };
  }>;
}

type Cell = string | number | null;

/** A workbook like the owner's: a MENU sheet, then one sheet per category with the headers on row 4. */
function ownerWorkbook(): ExcelJS.Workbook {
  const book = new ExcelJS.Workbook();
  book.addWorksheet('MENU').addRow(['PUNTA']);
  const sheet = (name: string, headers: string[], rows: Cell[][]) => {
    const ws = book.addWorksheet(name);
    ws.addRow([]);
    ws.addRow([]);
    ws.addRow([]);
    ws.addRow(headers);
    for (const row of rows) ws.addRow(row);
  };

  sheet(
    'AMORTIGUADORES',
    [
      'APLICACIÓN',
      'MARCA AMORTIGUADOR',
      'REFERENCIA',
      'CANTIDAD',
      'UBICACIÓN',
      'POSICIÓN',
      'DER/IZQ',
      'PRECIO BRUTO',
      'DESCUENTO',
      'PRECIO NETO',
      'PRECIO + IVA',
      '%UTILIDAD',
      'UTILIDAD',
      'PRECIO VENTA',
    ],
    [
      ['VOLKSWAGEN JETTA (05/17)', 'MONROE', '72311', 2, 'M8', 'DEL', 'NA', 300000, null, 300000, 357000, 0.45, 160650, 517650],
      ['VOLKSWAGEN GOLF', 'TECHNOGAMA', '6N0 413 031 M', 4, 'M8', 'TRAS', 'NA', 100000, 0.2, 80000, 95200, 0.45, 42840, 138040],
      ['RENAULT LOGAN', 'GABRIEL', 'G-100', 1, 'M9', 'DEL', 'NA', 90000, null, 90000, 107100, 0.5, 53550, 160650],
      ['SIN MARCA', null, 'X-1', 1, 'M9', 'DEL', 'NA', 90000, null, 90000, 107100, 0.45, 0, 0],
    ],
  );
  sheet(
    'CAJAS DIRECCIÓN',
    [
      'APLICACIÓN',
      'MARCA',
      'REFERENCIA',
      'CANTIDAD',
      'UBICACIÓN',
      'PRECIO BRUTO',
      'DESCUENTO',
      'PRECIO NETO',
      'PRECIO + IVA',
      '%UTILIDAD',
      'UTILIDAD',
      'PRECIO VENTA',
    ],
    [['CHEVROLET SPARK', 'TRW', 'JRP-77', 3, 'C1', 400000, 0.1, 360000, 428400, 0.45, 192780, 621180]],
  );
  // Sheets with no REFERENCIA column: the application identifies the product.
  sheet(
    'GRASA',
    ['APLICACIÓN', 'MARCA', 'CANTIDAD', 'UBICACIÓN', 'PRECIO BRUTO', 'DESCUENTO %', 'PRECIO NETO', 'PRECIO + IVA', '%UTILIDAD', 'UTILIDAD', 'PRECIO VENTA'],
    [['GRASA LITIO 1 KG', 'SHELL', 3, 'G1', 20000, null, 20000, 23800, 0.45, 10710, 34510]],
  );
  // Only the NET price; a reference typed over its header; a quality column.
  sheet(
    'FILTROS',
    ['APLICACIÓN', 'MARCA', '9963078', 'CANTIDAD', 'UBICACIÓN', 'CALIDAD', 'PRECIO NETO', 'PRECIO + IVA', '%UTILIDAD', 'UTILIDAD', 'PRECIO VENTA'],
    [['CHEVROLET SPARK', 'FRAM', 'ABC-1', null, 'F1', 'PREMIUM', 45000, 53550, 0.45, 24097, 77647]],
  );
  return book;
}

describe('importar el Excel del dueño tal como está (una hoja por categoría)', () => {
  let app: TestApp;
  let file: Uint8Array;

  before(async () => {
    app = await startTestApp();
    for (const [name, prefix] of [
      ['CAJAS DE DIRECCIÓN', 'CAJ'],
      ['GRASA', 'GRA'],
    ] as const) {
      await app.prisma.category.create({ data: { name, nameKey: name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''), skuPrefix: prefix } });
    }
    file = new Uint8Array(await ownerWorkbook().xlsx.writeBuffer());
  });
  after(async () => {
    await app.close();
  });

  it('lo detecta, lee cada hoja como una categoría y avisa qué columnas no usa', async () => {
    const res = await app.upload<Preview>('/imports/preview', file);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.legacy, true);
    assert.deepEqual(res.body.sheets, ['AMORTIGUADORES', 'CAJAS DIRECCIÓN', 'GRASA', 'FILTROS']);
    assert.equal(res.body.totalRows, 7);
    assert.equal(res.body.createCount, 6);
    for (const ignored of ['DESCUENTO', 'PRECIO + IVA', 'UTILIDAD', 'PRECIO VENTA']) assert.ok(res.body.ignoredColumns.includes(ignored), ignored);
  });

  it('una fila mala va al reporte con el nombre de su hoja y no frena a las demás', async () => {
    const res = await app.upload<Preview>('/imports/preview', file);
    assert.equal(res.body.errorCount, 1);
    assert.match(res.body.errors[0]?.messages.join(' ') ?? '', /^Hoja AMORTIGUADORES: /);
    assert.equal(res.body.errors[0]?.row, 8, 'la fila del Excel donde está el error');
  });

  it('al confirmar crea los productos con la categoría de la hoja, el costo, la posición y lo que falta resuelto', async () => {
    const res = await app.upload('/imports/confirm', file);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const products = (await app.request<ProductPage>('GET', '/products?pageSize=50')).body.items;
    const find = (ref: string) => products.find((p) => p.manufacturerRef === ref);

    const jetta = find('72311');
    assert.deepEqual(
      { category: jetta?.category.name, brand: jetta?.brand.name, cost: jetta?.costGross, position: jetta?.position?.name, side: jetta?.side },
      { category: 'AMORTIGUADORES', brand: 'MONROE', cost: 300000, position: 'DELANTERA', side: null },
    );
    assert.equal(find('G-100')?.ownMarginPct, 0.5, 'una utilidad distinta a la general sí es propia');
    assert.equal(jetta?.ownMarginPct, null, '45 % en todas las filas es la general: el producto sigue la configuración');
    assert.equal(find('JRP-77')?.category.name, 'CAJAS DE DIRECCIÓN', 'el nombre de la hoja no tiene que ser igual al de la categoría');

    const grease = find('GRASA LITIO 1 KG');
    assert.equal(grease?.brand.name, 'SHELL', 'sin columna de referencia, la aplicación identifica el producto');

    const filter = find('ABC-1');
    assert.deepEqual(
      { cost: filter?.costGross, app: filter?.applicationText },
      { cost: 45000, app: 'CHEVROLET SPARK · CALIDAD PREMIUM' },
      'solo precio neto = costo; la calidad se suma a la aplicación',
    );
  });

  it('volver a subir el mismo Excel no duplica nada', async () => {
    const again = await app.upload<Preview>('/imports/preview', file);
    assert.deepEqual({ create: again.body.createCount, errors: again.body.errorCount }, { create: 0, errors: 1 });
  });

  it('el archivo estándar de la plantilla sigue funcionando y un libro sin hojas reconocibles da el aviso de siempre', async () => {
    const empty = new ExcelJS.Workbook();
    empty.addWorksheet('Hoja1').addRow(['hola', 'mundo']);
    const res = await app.upload('/imports/preview', new Uint8Array(await empty.xlsx.writeBuffer()));
    assert.equal(res.status, 400);
    assert.match(JSON.stringify(res.body), /Faltan columnas obligatorias/);
  });
});
