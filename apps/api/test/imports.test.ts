import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import ExcelJS from 'exceljs';
import { ProductsService } from '../src/inventory/products.service';
import { startTestApp, type TestApp } from './helpers/test-app';

interface Preview {
  totalRows: number;
  createCount: number;
  updateCount: number;
  errorCount: number;
  newBrands: string[];
  errors: Array<{ row: number; messages: string[] }>;
}

interface Result {
  createdCount: number;
  updatedCount: number;
  unchangedCount: number;
  errorCount: number;
  stockAdjustedCount: number;
  stopped: { rowNumber: number; reason: string } | null;
}

type Row = Record<string, string | number>;

const HEADERS = ['CATEGORÍA', 'PROVEEDOR', 'MARCA', 'REFERENCIA', 'APLICACIÓN', 'POSICIÓN', 'LADO', 'CANTIDAD', 'PRECIO BRUTO', 'LIBRO FISCAL'];

/** Builds an .xlsx in memory with the standard template headers. */
async function workbook(rows: Row[]): Promise<Uint8Array> {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('Productos');
  sheet.addRow(HEADERS);
  for (const row of rows) sheet.addRow(HEADERS.map((h) => row[h] ?? null));
  return new Uint8Array(await book.xlsx.writeBuffer());
}

describe('importación de Excel', () => {
  let app: TestApp;
  before(async () => {
    app = await startTestApp();
  });
  after(async () => {
    await app.close();
  });

  const good: Row = {
    CATEGORÍA: 'FILTROS',
    MARCA: 'Monroe',
    REFERENCIA: 'imp-1',
    APLICACIÓN: 'ford fiesta',
    CANTIDAD: 3,
    'PRECIO BRUTO': 100000,
  };

  const preview = async (rows: Row[]) => (await app.upload<Preview>('/imports/preview', await workbook(rows))).body;

  it('LIBRO FISCAL: SI marca el producto, vacío no lo marca, y un valor raro es error de la fila (2 productos)', async () => {
    const res = await app.upload<Result>(
      '/imports/confirm',
      await workbook([
        { ...good, REFERENCIA: 'fis-si', 'LIBRO FISCAL': 'Sí' },
        { ...good, REFERENCIA: 'fis-vacio' },
      ]),
    );
    assert.equal(res.body.createdCount, 2, JSON.stringify(res.body));
    const flag = async (ref: string) => (await app.prisma.product.findFirstOrThrow({ where: { refKey: ref } })).fiscalBook;
    assert.deepEqual([await flag('fis-si'), await flag('fis-vacio')], [true, false]);
    const bad = await preview([{ ...good, REFERENCIA: 'fis-raro', 'LIBRO FISCAL': 'tal vez' }]);
    assert.match(JSON.stringify(bad.errors), /LIBRO FISCAL: Escribe SI o NO/);
  });

  it('con «actualizar stock», un producto existente queda EXACTAMENTE con la cantidad del Excel y su kardex cuadra (B-15)', async () => {
    await app.upload<Result>('/imports/confirm', await workbook([{ ...good, REFERENCIA: 'stk-1', CANTIDAD: 2 }]));
    const res = await app.upload<Result>('/imports/confirm?updateStock=true', await workbook([{ ...good, REFERENCIA: 'stk-1', CANTIDAD: 7 }]));
    assert.equal(res.body.stockAdjustedCount, 1, JSON.stringify(res.body));
    const product = await app.prisma.product.findFirstOrThrow({ where: { refKey: 'stk-1' } });
    assert.equal(product.stockOnHand, 7);
    const kardex = await app.prisma.stockMovement.aggregate({ where: { productId: product.id }, _sum: { signedDelta: true } });
    assert.equal(kardex._sum.signedDelta, 7);
  });

  it('un error inesperado en una fila detiene la importación en orden: avisa la fila, deja la auditoría y reimportar no duplica (B-15)', async () => {
    const products = app.nest.get(ProductsService);
    const original = products.create.bind(products);
    let calls = 0;
    products.create = (...args: Parameters<typeof original>) => (++calls === 2 ? Promise.reject(new Error('fallo inesperado')) : original(...args));
    const file = await workbook([
      { ...good, REFERENCIA: 'stop-1' },
      { ...good, REFERENCIA: 'stop-2' },
      { ...good, REFERENCIA: 'stop-3' },
    ]);
    let res;
    try {
      res = await app.upload<Result>('/imports/confirm', file);
    } finally {
      products.create = original;
    }
    assert.equal(res.status, 200, 'no es un error 500 genérico');
    assert.equal(res.body.createdCount, 1);
    assert.equal(res.body.stopped?.rowNumber, 3, 'fila 3 del Excel (la 1 es el encabezado)');
    const audit = await app.prisma.auditLog.findFirstOrThrow({ where: { action: 'IMPORT' }, orderBy: { createdAt: 'desc' } });
    assert.equal(JSON.parse(audit.changes ?? '{}').stoppedAtRow, 3);

    const again = await app.upload<Result>('/imports/confirm', file);
    assert.equal(again.body.stopped, null);
    // La que ya estaba es igual a la del archivo: no se toca (2026-12-12: solo se guarda lo que cambió).
    assert.deepEqual(
      [again.body.createdCount, again.body.updatedCount, again.body.unchangedCount],
      [2, 0, 1],
      'crea las que faltaban y no reescribe la que ya estaba',
    );
    assert.equal(await app.prisma.product.count({ where: { refKey: { in: ['stop-1', 'stop-2', 'stop-3'] } } }), 3);
  });

  it('una fila válida se importa: referencia y aplicación en mayúsculas, precio calculado y stock inicial', async () => {
    const res = await app.upload<Result>('/imports/confirm', await workbook([good]));
    assert.equal(res.status, 200);
    assert.equal(res.body.createdCount, 1);
    const product = await app.prisma.product.findFirstOrThrow({ where: { refKey: 'imp-1' } });
    assert.equal(product.manufacturerRef, 'IMP-1');
    assert.equal(product.applicationText, 'FORD FIESTA');
    assert.equal(product.salePrice, 173000);
    assert.equal(product.stockOnHand, 3);
  });

  it('volver a importar la misma fila actualiza, no duplica (y el stock no se toca sin permiso)', async () => {
    const res = await app.upload<Result>('/imports/confirm', await workbook([{ ...good, CANTIDAD: 50, 'PRECIO BRUTO': 200000 }]));
    assert.equal(res.body.updatedCount, 1);
    assert.equal(res.body.createdCount, 0);
    const products = await app.prisma.product.findMany({ where: { refKey: 'imp-1' } });
    assert.equal(products.length, 1);
    assert.equal(products[0]?.stockOnHand, 3);
    assert.equal(products[0]?.costGross, 200000);
  });

  it('una marca nueva se crea (en mayúsculas)', async () => {
    const result = await preview([{ ...good, MARCA: 'Gabriel', REFERENCIA: 'imp-2' }]);
    assert.deepEqual(result.newBrands, ['Gabriel']);
    await app.upload('/imports/confirm', await workbook([{ ...good, MARCA: 'Gabriel', REFERENCIA: 'imp-2' }]));
    assert.ok(await app.prisma.brand.findFirst({ where: { name: 'GABRIEL' } }));
  });

  it('un proveedor que no existe es un error de la fila (se crea en Configuración, con sus datos)', async () => {
    const result = await preview([{ ...good, REFERENCIA: 'imp-3', PROVEEDOR: 'Inventado SA' }]);
    assert.equal(result.errorCount, 1);
    assert.match(result.errors[0]?.messages.join(' ') ?? '', /PROVEEDOR/);
    assert.equal(await app.prisma.supplier.count({ where: { nameKey: 'inventado sa' } }), 0);
  });

  it('un proveedor que existe se asigna al producto', async () => {
    const res = await app.upload<Result>('/imports/confirm', await workbook([{ ...good, REFERENCIA: 'imp-4', PROVEEDOR: 'abin' }]));
    assert.equal(res.body.createdCount, 1);
    const product = await app.prisma.product.findFirstOrThrow({ where: { refKey: 'imp-4' }, include: { supplier: true } });
    assert.equal(product.supplier?.name, 'ABIN');
  });

  it('la categoría que exige posición y lado los pide en las filas nuevas', async () => {
    const result = await preview([{ ...good, CATEGORÍA: 'PUNTAS', REFERENCIA: 'imp-5' }]);
    assert.equal(result.errorCount, 1);
    assert.match(result.errors[0]?.messages.join(' ') ?? '', /POSICIÓN y LADO/);

    const ok = await preview([{ ...good, CATEGORÍA: 'PUNTAS', REFERENCIA: 'imp-5', POSICIÓN: 'delantera', LADO: 'izq' }]);
    assert.equal(ok.errorCount, 0);
    assert.equal(ok.createCount, 1);
  });

  it('acepta las abreviaturas viejas de posición y lado, y «NA» como vacío', async () => {
    const abbreviated = await preview([{ ...good, REFERENCIA: 'imp-6', POSICIÓN: 'DEL', LADO: 'NA' }]);
    assert.equal(abbreviated.errorCount, 0);
  });

  it('una posición que no está en la lista es un error', async () => {
    const result = await preview([{ ...good, REFERENCIA: 'imp-7', POSICIÓN: 'lateral' }]);
    assert.equal(result.errorCount, 1);
    assert.match(result.errors[0]?.messages.join(' ') ?? '', /POSICIÓN/);
  });

  it('las filas con errores no se importan, pero las válidas sí (importación estricta por fila)', async () => {
    const res = await app.upload<Result>(
      '/imports/confirm',
      await workbook([
        { ...good, REFERENCIA: 'imp-8' },
        { ...good, REFERENCIA: 'imp-9', 'PRECIO BRUTO': 'abc' },
        { ...good, CATEGORÍA: 'NO EXISTE', REFERENCIA: 'imp-10' },
      ]),
    );
    assert.equal(res.body.createdCount, 1);
    assert.equal(res.body.errorCount, 2);
    assert.equal(await app.prisma.product.count({ where: { refKey: { in: ['imp-9', 'imp-10'] } } }), 0);
  });

  it('rechaza el mismo producto repetido dentro del archivo', async () => {
    const result = await preview([
      { ...good, REFERENCIA: 'imp-11' },
      { ...good, REFERENCIA: 'IMP-11' },
    ]);
    assert.equal(result.errorCount, 1);
    assert.match(result.errors[0]?.messages.join(' ') ?? '', /repetida/i);
  });

  it('una fila SIN proveedor no crea un repuesto que ya existe CON proveedor (regla del usuario 2026-11-29)', async () => {
    const res = await app.upload<Result>('/imports/confirm', await workbook([{ ...good, REFERENCIA: 'imp-20', PROVEEDOR: 'abin' }]));
    assert.equal(res.body.createdCount, 1);
    const result = await preview([{ ...good, REFERENCIA: 'imp-20' }]);
    assert.deepEqual({ creates: result.createCount, errors: result.errorCount }, { creates: 0, errors: 1 });
    assert.match(result.errors[0]?.messages.join(' ') ?? '', /ya existe con el proveedor ABIN/);
  });

  it('en el mismo archivo, la fila SIN proveedor de un repuesto que otra fila trae CON proveedor es error (en cualquier orden)', async () => {
    for (const rows of [
      [
        { ...good, REFERENCIA: 'imp-21', PROVEEDOR: 'abin' },
        { ...good, REFERENCIA: 'imp-21' },
      ],
      [
        { ...good, REFERENCIA: 'imp-22' },
        { ...good, REFERENCIA: 'imp-22', PROVEEDOR: 'abin' },
      ],
    ]) {
      const result = await preview(rows);
      assert.deepEqual({ creates: result.createCount, errors: result.errorCount }, { creates: 1, errors: 1 });
      assert.match(result.errors[0]?.messages.join(' ') ?? '', /también está en la fila \d con el proveedor/);
    }
  });

  it('rechaza un archivo que no es un Excel y uno sin las columnas obligatorias', async () => {
    const notExcel = await app.upload('/imports/preview', new TextEncoder().encode('esto no es un excel'));
    assert.equal(notExcel.status, 400);

    const book = new ExcelJS.Workbook();
    book.addWorksheet('Productos').addRow(['MARCA']);
    const missing = await app.upload('/imports/preview', new Uint8Array(await book.xlsx.writeBuffer()));
    assert.equal(missing.status, 400);
    assert.match(JSON.stringify(missing.body), /Faltan columnas/);
  });

  it('la plantilla se descarga como un Excel con las columnas y las listas de valores válidos', async () => {
    const res = await app.download('/imports/template.xlsx');
    assert.equal(res.status, 200);
    assert.match(res.contentType, /spreadsheetml/);
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(Buffer.from(res.bytes) as unknown as ArrayBuffer);
    const headers = (book.getWorksheet('Productos')?.getRow(1).values as Array<string | undefined>).filter(Boolean).map((h) => String(h).replace(' *', ''));
    for (const expected of ['CATEGORÍA', 'MARCA', 'REFERENCIA', 'PROVEEDOR', 'POSICIÓN', 'LADO', 'PRECIO BRUTO'])
      assert.ok(headers.includes(expected), `falta la columna ${expected}`);
    const lists = book.getWorksheet('Listas');
    assert.equal(lists?.getCell('B2').value, 'DELANTERA');
  });
});
