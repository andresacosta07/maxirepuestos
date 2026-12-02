import { describe, expect, it } from 'vitest';
import type { Suggestion } from '@maxi/shared';
import { EMPTY_SUGGESTION_FILTERS, NO_SUPPLIER_FILTER, distinctSorted, suggestionMatches, type SuggestionFilters } from './suggestionFilters';

const item = {
  productId: 'p1',
  sku: 'AMO-000001',
  brand: 'MONROE',
  ref: '72311',
  application: 'VOLKSWAGEN JETTA (05/17), BORA',
  category: 'AMORTIGUADORES',
} as Suggestion;

const filters = (patch: Partial<SuggestionFilters>): SuggestionFilters => ({ ...EMPTY_SUGGESTION_FILTERS, ...patch });
const row = { supplierId: 'sup-1', picked: true };

describe('filtros de «Por pedir»', () => {
  it('sin filtros se ve todo', () => {
    expect(suggestionMatches(item, row, EMPTY_SUGGESTION_FILTERS)).toBe(true);
  });

  it('busca por marca, referencia, aplicación, SKU o categoría, con varias palabras y sin importar tildes ni mayúsculas', () => {
    expect(suggestionMatches(item, row, filters({ q: 'monroe jetta' }))).toBe(true);
    expect(suggestionMatches(item, row, filters({ q: '72311' }))).toBe(true);
    expect(suggestionMatches(item, row, filters({ q: 'amo-000001' }))).toBe(true);
    expect(suggestionMatches(item, row, filters({ q: 'amortiguadores bóra' }))).toBe(true);
    expect(suggestionMatches(item, row, filters({ q: 'monroe spark' })), 'todas las palabras deben aparecer').toBe(false);
  });

  it('filtra por el proveedor al que se pedirá, incluido «sin proveedor»', () => {
    expect(suggestionMatches(item, row, filters({ supplierId: 'sup-1' }))).toBe(true);
    expect(suggestionMatches(item, row, filters({ supplierId: 'sup-2' }))).toBe(false);
    expect(suggestionMatches(item, { supplierId: '', picked: false }, filters({ supplierId: NO_SUPPLIER_FILTER }))).toBe(true);
    expect(suggestionMatches(item, row, filters({ supplierId: NO_SUPPLIER_FILTER }))).toBe(false);
  });

  it('filtra por categoría, marca y si está marcado', () => {
    expect(suggestionMatches(item, row, filters({ category: 'AMORTIGUADORES', brand: 'MONROE' }))).toBe(true);
    expect(suggestionMatches(item, row, filters({ brand: 'CORVEN' }))).toBe(false);
    expect(suggestionMatches(item, row, filters({ marked: 'YES' }))).toBe(true);
    expect(suggestionMatches(item, row, filters({ marked: 'NO' }))).toBe(false);
    expect(suggestionMatches(item, { ...row, picked: false }, filters({ marked: 'NO' }))).toBe(true);
  });

  it('las opciones de las listas salen sin repetir y en orden', () => {
    expect(distinctSorted(['TOPES', 'ÁRBOL', 'AMORTIGUADORES', 'TOPES'])).toEqual(['AMORTIGUADORES', 'ÁRBOL', 'TOPES']);
  });
});
