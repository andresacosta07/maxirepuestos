import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { after, before, describe, it } from 'node:test';
import ExcelJS from 'exceljs';
import { MAX_UNCOMPRESSED_BYTES, zipUncompressedSize } from '../src/imports/zip-size';
import { startTestApp, type TestApp } from './helpers/test-app';

/** Un ZIP mínimo cuyo índice DICE que un archivo ocupa `declared` bytes descomprimido (como un «zip bomb»), sin datos reales. */
function zipDeclaring(declared: number): Buffer {
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0); // «PK\x03\x04»: así empieza todo ZIP (y todo .xlsx)
  const name = Buffer.from('xl/worksheets/sheet1.xml');
  const entry = Buffer.alloc(46);
  entry.writeUInt32LE(0x02014b50, 0);
  entry.writeUInt32LE(1000, 20); // comprimido: 1 KB
  entry.writeUInt32LE(declared, 24); // descomprimido: lo que diga la prueba
  entry.writeUInt16LE(name.length, 28);
  const directory = Buffer.concat([entry, name]);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(local.length, 16);
  return Buffer.concat([local, directory, end]);
}

describe('Excel que se infla al descomprimirlo («zip bomb», B-5)', () => {
  it('una plantilla normal se mide sin descomprimirla y queda muy por debajo del límite', async () => {
    const book = new ExcelJS.Workbook();
    const sheet = book.addWorksheet('Productos');
    for (let i = 0; i < 2000; i++) sheet.addRow(['FILTROS', 'MONROE', `REF-${i}`, 'CHEVROLET SPARK', 3, 100000]);
    const size = zipUncompressedSize(Buffer.from(await book.xlsx.writeBuffer()));
    assert.ok(size, 'debe leer el índice');
    assert.ok(size.bytes > 0 && size.bytes < MAX_UNCOMPRESSED_BYTES, `${size.bytes} bytes`);
  });

  it('lee lo que DICE el índice: un archivo que se declara de 100 MB supera el límite', () => {
    assert.equal(zipUncompressedSize(zipDeclaring(100 * 1024 * 1024))?.bytes, 100 * 1024 * 1024);
  });

  it('un archivo que no es un ZIP válido no se acepta', () => {
    assert.equal(zipUncompressedSize(Buffer.from('esto no es un excel, solo texto')), null);
  });

  it('el Excel real de inventario del dueño queda dentro del límite (solo en el PC donde está; no va en git)', (t) => {
    const real = resolve(__dirname, '../../../../docs/INVENTARIO MAXIREPUESTOS.xlsm');
    if (!existsSync(real)) {
      t.skip('el Excel real no está en este equipo');
      return;
    }
    const size = zipUncompressedSize(readFileSync(real));
    assert.ok(size && size.bytes < MAX_UNCOMPRESSED_BYTES, JSON.stringify(size));
  });

  describe('en la API', () => {
    let app: TestApp;
    before(async () => {
      app = await startTestApp();
    });
    after(async () => {
      await app.close();
    });

    it('la vista previa de importación rechaza el archivo inflado con un mensaje claro, sin intentar abrirlo', async () => {
      const res = await app.upload<{ message: string }>('/imports/preview', new Uint8Array(zipDeclaring(200 * 1024 * 1024)));
      assert.equal(res.status, 400);
      assert.match(res.body.message, /demasiado grande por dentro/);
    });
  });
});
