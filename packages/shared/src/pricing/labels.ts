import type { MarginSource, RoundingRule } from './types';

/** Spanish labels for the UI only. The API and the database always use the English codes. */
export const ROUNDING_RULE_LABELS: Record<RoundingRule, string> = {
  NONE: 'Sin redondeo',
  NEAREST_50: 'Al 50 más cercano',
  NEAREST_100: 'Al 100 más cercano',
  NEAREST_1000: 'Al 1.000 más cercano',
};

export const MARGIN_SOURCE_LABELS: Record<MarginSource, string> = {
  PRODUCT: 'Propia de este producto',
  CATEGORY: 'De la categoría',
  GENERAL: 'Configuración general',
};
