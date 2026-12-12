import { describe, expect, it } from 'vitest';
import { formatCop } from '../format';
import { mapHeaders } from './columns';
import { productChanges, type EditableSnapshot } from './changes';

const BEFORE: EditableSnapshot = {
  supplier: 'REFAX',
  brand: 'WURTEX',
  ref: 'TY00270',
  application: 'TOYOTA HILUX',
  position: 'DELANTERA',
  side: 'IZQ/DER',
  locations: ['M8', 'M9'],
  stockMin: 1,
  targetStock: 2,
  barcode: null,
  costGross: 100000,
  marginPct: null,
  fiscalBook: true,
};

describe('cambios de una fila del Excel sobre un producto existente', () => {
  it('una fila igual a lo que hay no cambia nada (mayúsculas, tildes y orden de ubicaciones no cuentan)', () => {
    expect(productChanges(BEFORE, { ...BEFORE, supplier: 'refax', brand: 'Wurtex', locations: ['m9', 'M8'], position: 'Delantera' })).toEqual([]);
  });

  it('solo lista lo que cambió, con el valor de antes y el de después', () => {
    const changes = productChanges(BEFORE, { costGross: 108000, marginPct: 0.5, stockMin: 1 });
    expect(changes).toEqual([
      { field: 'costGross', label: 'Precio bruto', before: formatCop(100000), after: formatCop(108000) },
      { field: 'marginPct', label: 'Utilidad propia', before: 'La de la configuración', after: '50 %' },
    ]);
  });

  it('un campo que la fila no trae no se toca', () => {
    expect(productChanges(BEFORE, { ref: 'TY00270' })).toEqual([]);
    expect(productChanges({ ...BEFORE, marginPct: 0.45 }, { marginPct: 0.45000000001 })).toEqual([]);
  });

  it('la columna informativa del Excel para editar no se reporta como ignorada', () => {
    const headers = ['SKU', 'CATEGORÍA', 'MARCA', 'REFERENCIA', 'APLICACIÓN', 'CANTIDAD', 'PRECIO BRUTO', 'PRECIO DE VENTA ACTUAL (informativo)', 'OTRA'];
    const mapping = mapHeaders(headers.map((text, i) => ({ column: i + 1, text })));
    expect(mapping.missing).toEqual([]);
    expect(mapping.ignored).toEqual(['OTRA']);
  });
});
