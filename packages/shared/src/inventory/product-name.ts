/**
 * El NOMBRE con que se muestra un repuesto (decisión del usuario 2026-12-01): lo primero que se lee es QUÉ es, la categoría y la
 * aplicación («AMORTIGUADORES · AMORT. A GAS TRAS. CHEVROLET SPARK GT 11/»), y debajo, más pequeño, la marca y la referencia con la
 * posición y el lado («TECHNOGAMA 95026519 · TRASERA IZQ/DER»). Los productos no tienen un campo «nombre»: se arma con lo que hay.
 */
export interface ProductNameParts {
  category: string;
  application: string;
}

export interface ProductDetailParts {
  brand: string;
  ref: string;
  position?: string | null;
  side?: string | null;
}

/** Quita espacios repetidos y las comas o puntos y coma que sobran al final (la carga inicial trae «…PASSAT (06/17),»). */
const tidy = (text: string): string =>
  text
    .replace(/\s+/g, ' ')
    .replace(/[\s,;]+$/, '')
    .trim();

/** «CATEGORÍA · APLICACIÓN»; sin aplicación, solo la categoría. */
export function productName(p: ProductNameParts): string {
  const category = tidy(p.category);
  const application = tidy(p.application);
  if (application === '') return category;
  if (category === '') return application;
  return `${category} · ${application}`;
}

/** «MARCA REFERENCIA · POSICIÓN LADO»; sin posición ni lado, solo la marca y la referencia. */
export function productDetail(p: ProductDetailParts): string {
  const part = tidy(`${p.brand} ${p.ref}`);
  const placement = tidy([p.position, p.side].filter(Boolean).join(' '));
  return placement === '' ? part : `${part} · ${placement}`;
}
