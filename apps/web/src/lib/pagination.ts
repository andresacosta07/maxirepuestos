/** Cuántos productos por página se pueden elegir en las listas largas. */
export const PAGE_SIZES = [10, 25, 50, 100] as const;

/** «Mostrando 26–50 de 1.593»: el primero y el último de la página y cuántas páginas hay (siempre al menos 1). */
export function pageRange(page: number, pageSize: number, total: number): { first: number; last: number; pages: number } {
  return {
    first: total > 0 ? (page - 1) * pageSize + 1 : 0,
    last: Math.min(page * pageSize, total),
    pages: Math.max(1, Math.ceil(total / pageSize)),
  };
}
