import { describe, expect, it } from 'vitest';
import {
  LEGACY_SKIP_SHEETS,
  classifyLegacyHeader,
  legacyCategoryName,
  listKey,
  looksLikeLegacyHeader,
  mapHeaders,
  matchImportHeader,
  parseImportRow,
  samePercent,
  type RawRow,
} from './index';

const base: RawRow = {
  category: 'Amortiguadores',
  brand: 'MONROE',
  ref: 72311,
  application: 'VOLKSWAGEN JETTA (05/17)',
  quantity: 2,
  costGross: 300000,
};

const errorsOf = (raw: RawRow): string[] => {
  const result = parseImportRow(raw);
  return result.ok ? [] : result.errors;
};

describe('import headers', () => {
  it('matches headers ignoring accents, case, asterisks and notes', () => {
    expect(matchImportHeader('CATEGORÍA *')).toBe('category');
    expect(matchImportHeader('categoria')).toBe('category');
    expect(matchImportHeader('Utilidad % (ej. 45%)')).toBe('marginPct');
    expect(matchImportHeader('%UTILIDAD')).toBe('marginPct');
    expect(matchImportHeader('DER/IZQ')).toBe('side'); // the old header still works
    expect(matchImportHeader('LADO')).toBe('side');
  });

  it('columns that the system calculates or configures are not part of the template', () => {
    for (const header of ['PRECIO NETO', 'DESCUENTO', 'IVA %', 'MÉTODO', 'PRECIO VENTA']) expect(matchImportHeader(header)).toBeUndefined();
  });

  it('reports missing required, ignored and repeated columns', () => {
    const mapping = mapHeaders([
      { column: 1, text: 'MARCA' },
      { column: 2, text: 'REFERENCIA' },
      { column: 3, text: 'DESCUENTO' },
      { column: 4, text: 'marca' },
    ]);
    expect(mapping.ignored).toEqual(['DESCUENTO']);
    expect(mapping.duplicated).toEqual(['MARCA']);
    expect(mapping.missing).toEqual(expect.arrayContaining(['CATEGORÍA', 'APLICACIÓN', 'CANTIDAD', 'PRECIO BRUTO']));
    expect(mapping.missing).not.toContain('MARCA');
  });
});

describe('parseImportRow', () => {
  it('accepts a minimal valid row and treats a numeric reference as text', () => {
    const result = parseImportRow(base);
    expect(result).toMatchObject({ ok: true, value: { category: 'Amortiguadores', ref: '72311', quantity: 2, costGross: 300000, locations: [] } });
  });

  it('requires the mandatory columns, naming each one (the gross price is always required)', () => {
    const errors = errorsOf({});
    expect(errors).toEqual(
      expect.arrayContaining([
        'CATEGORÍA: Es obligatorio',
        'MARCA: Es obligatorio',
        'REFERENCIA: Es obligatorio',
        'CANTIDAD: Es obligatorio',
        'PRECIO BRUTO: Es obligatorio',
      ]),
    );
  });

  it('the product own margin is optional and accepted as 0.45, "0,45" or "45%"', () => {
    expect(parseImportRow(base)).toMatchObject({ ok: true });
    expect(parseImportRow({ ...base, marginPct: '45%' })).toMatchObject({ ok: true, value: { marginPct: 0.45 } });
    expect(parseImportRow({ ...base, marginPct: '0,5' })).toMatchObject({ ok: true, value: { marginPct: 0.5 } });
    expect(parseImportRow({ ...base, marginPct: 0.6 })).toMatchObject({ ok: true, value: { marginPct: 0.6 } });
    expect(errorsOf({ ...base, marginPct: 45 })[0]).toMatch(/UTILIDAD %: Muy alto/);
  });

  it('rejects money written with separators ("300.000" is ambiguous)', () => {
    expect(errorsOf({ ...base, costGross: '300.000' })[0]).toMatch(/PRECIO BRUTO/);
    expect(parseImportRow({ ...base, costGross: '300000' })).toMatchObject({ ok: true });
  });

  it('rounds decimal pesos and rejects negatives', () => {
    expect(parseImportRow({ ...base, costGross: 27380.4 })).toMatchObject({ ok: true, value: { costGross: 27380 } });
    expect(errorsOf({ ...base, costGross: -5 })[0]).toMatch(/PRECIO BRUTO/);
  });

  it('quantity must be a whole number', () => {
    expect(errorsOf({ ...base, quantity: 1.5 })[0]).toMatch(/CANTIDAD/);
    expect(errorsOf({ ...base, quantity: -1 })[0]).toMatch(/CANTIDAD/);
    expect(parseImportRow({ ...base, quantity: '3' })).toMatchObject({ ok: true, value: { quantity: 3 } });
  });

  it('keeps position and side as typed (the importer matches them with the lists) and splits locations', () => {
    const r = parseImportRow({ ...base, position: 'Delantera', side: 'IZQ/DER', locations: 'M8, M9' });
    expect(r).toMatchObject({ ok: true, value: { position: 'Delantera', side: 'IZQ/DER', locations: ['M8', 'M9'] } });
    expect(errorsOf({ ...base, locations: 'M8, m8' })[0]).toMatch(/UBICACIÓN/);
  });

  it('listKey expands the old abbreviations and ignores accents and case', () => {
    expect(listKey('DEL')).toBe('delantera');
    expect(listKey(' Tras ')).toBe('trasera');
    expect(listKey('SUPERIOR')).toBe('superior');
    expect(listKey('NA')).toBe('');
    expect(listKey('N/A')).toBe('');
    expect(listKey('der')).toBe('der');
    expect(listKey('IZQ/DER')).toBe('izq/der');
    expect(listKey('Ambos')).toBe('izq/der');
  });

  it('the target stock cannot be below the minimum', () => {
    expect(errorsOf({ ...base, stockMin: 3, targetStock: 2 })[0]).toMatch(/STOCK OBJETIVO/);
    expect(parseImportRow({ ...base, stockMin: 1, targetStock: 4 })).toMatchObject({ ok: true, value: { stockMin: 1, targetStock: 4 } });
  });

  it('validates the SKU format and uppercases it', () => {
    expect(errorsOf({ ...base, sku: 'amo-12' })[0]).toMatch(/SKU/);
    expect(parseImportRow({ ...base, sku: 'amo-000123' })).toMatchObject({ ok: true, value: { sku: 'AMO-000123' } });
  });

  it('rejects dates and booleans in text columns', () => {
    expect(errorsOf({ ...base, application: new Date() })[0]).toMatch(/APLICACIÓN/);
    expect(errorsOf({ ...base, brand: true })[0]).toMatch(/MARCA/);
  });

  it('limits text length', () => {
    expect(errorsOf({ ...base, application: 'x'.repeat(201) })[0]).toMatch(/Máximo 200/);
  });
});

describe('el Excel actual del dueño (una hoja por categoría)', () => {
  it('la hoja dice la categoría, aunque el nombre no sea igual al de la categoría', () => {
    expect(legacyCategoryName('AMORTIGUADORES')).toBe('AMORTIGUADORES');
    expect(legacyCategoryName('CAJAS DIRECCIÓN')).toBe('Cajas de dirección');
    expect(legacyCategoryName('PASTILLAS FRENOS')).toBe('Pastillas de freno');
    expect(legacyCategoryName('CAUCHO BARRA EST.')).toBe('Caucho barra estabilizadora');
    expect(legacyCategoryName('GUARDA POLVOS')).toBe('Guardapolvos');
    expect(legacyCategoryName('LIQUIDO FRENOS')).toBe('Líquido de frenos');
    expect(legacyCategoryName('BOMBA DE CLUTCH ')).toBe('BOMBA DE CLUTCH');
  });

  it('reconoce los encabezados de sus hojas', () => {
    const roles = (headers: string[]) => headers.map((h) => classifyLegacyHeader(h));
    expect(roles(['APLICACIÓN', 'MARCA AMORTIGUADOR', 'REFERENCIA', 'CANTIDAD', 'UBICACIÓN', 'POSICIÓN', 'DER/IZQ', 'PRECIO BRUTO'])).toEqual([
      'application',
      'brand',
      'ref',
      'quantity',
      'locations',
      'position',
      'side',
      'costGross',
    ]);
    expect(roles(['DEL/TRAS', 'SUP/INF', 'LADO', 'PRECIO NETO', '%UTILIDAD'])).toEqual(['position', 'position', 'side', 'net', 'marginPct']);
    expect(roles(['MEDIDAS', 'CALIDAD', 'M/H'])).toEqual(['extra', 'extra', 'extra']);
  });

  it('lo que calcula el sistema no se lee', () => {
    expect(['DESCUENTO', 'DESCUENTO %', 'PRECIO + IVA', 'UTILIDAD', 'PRECIO VENTA'].map(classifyLegacyHeader)).toEqual(Array(5).fill('ignored'));
  });

  it('una referencia escrita encima del encabezado no se reconoce (se trata como referencia) y los títulos de la plantilla también valen', () => {
    expect(classifyLegacyHeader('9963078')).toBeUndefined();
    expect(classifyLegacyHeader('PROVEEDOR')).toBe('supplier');
    expect(classifyLegacyHeader('SKU')).toBe('sku');
    expect(classifyLegacyHeader('CATEGORÍA')).toBeUndefined(); // la categoría la da la hoja
  });

  it('una fila de encabezados tiene marca y cantidad; la utilidad 45 % igual a la general no cuenta como propia', () => {
    expect(looksLikeLegacyHeader(['application', 'brand', 'quantity'])).toBe(true);
    expect(looksLikeLegacyHeader([undefined, undefined, 'application'])).toBe(false);
    expect(samePercent(0.45, 0.45000000000000007)).toBe(true);
    expect(samePercent(0.5, 0.45)).toBe(false);
    expect(LEGACY_SKIP_SHEETS.has('menu')).toBe(true);
  });
});
