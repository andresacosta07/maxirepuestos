/** Cuántos filtros están puestos: textos con algo escrito (sin contar espacios) y casillas marcadas. */
export function activeFilterCount(values: readonly unknown[]): number {
  return values.filter((v) => (typeof v === 'string' ? v.trim() !== '' : v === true)).length;
}
