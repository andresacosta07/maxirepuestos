import { buildSearchText, searchTerms, type Suggestion } from '@maxi/shared';

/**
 * Filtros de «Por pedir» (2026-12-02, idea del usuario: encontrar un producto para marcarlo o desmarcarlo sin recorrer toda la
 * lista). Todo se filtra en el navegador: la pantalla ya tiene cargados todos los productos por pedir.
 */
export interface SuggestionFilters {
  /** Marca, referencia, aplicación, SKU o categoría; varias palabras, todas deben aparecer, sin importar tildes. */
  q: string;
  /** El proveedor al que se pedirá (el del producto o al que se movió); NO_SUPPLIER_FILTER = los sin proveedor. */
  supplierId: string;
  category: string;
  brand: string;
  marked: '' | MarkedFilter;
}

export type MarkedFilter = 'YES' | 'NO';

/** Valor del filtro de proveedor para «Sin proveedor» (el id vacío ya significa «todos»). */
export const NO_SUPPLIER_FILTER = 'NONE';

export const EMPTY_SUGGESTION_FILTERS: SuggestionFilters = { q: '', supplierId: '', category: '', brand: '', marked: '' };

/** Lo que se sabe de una fila además del producto: a qué proveedor va y si está marcada. */
export interface RowState {
  supplierId: string;
  picked: boolean;
}

/** Si un producto cumple todos los filtros puestos. */
export function suggestionMatches(item: Suggestion, row: RowState, filters: SuggestionFilters): boolean {
  if (filters.supplierId && filters.supplierId !== (row.supplierId || NO_SUPPLIER_FILTER)) return false;
  if (filters.category && item.category !== filters.category) return false;
  if (filters.brand && item.brand !== filters.brand) return false;
  if (filters.marked === 'YES' && !row.picked) return false;
  if (filters.marked === 'NO' && row.picked) return false;
  const terms = searchTerms(filters.q);
  if (terms.length === 0) return true;
  const text = buildSearchText([item.brand, item.ref, item.application, item.sku, item.category]);
  return terms.every((term) => text.includes(term));
}

/** Los valores distintos de una lista, ordenados como en español (para armar las opciones de categoría y marca). */
export function distinctSorted(values: readonly string[]): string[] {
  return [...new Set(values)].sort((a, b) => a.localeCompare(b, 'es'));
}
