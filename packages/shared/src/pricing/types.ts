export const ROUNDING_RULES = ['NONE', 'NEAREST_50', 'NEAREST_100', 'NEAREST_1000'] as const;
export type RoundingRule = (typeof ROUNDING_RULES)[number];

/**
 * The general settings (a single set for the whole shop).
 * Percentages are fractions (0.45 = 45 %).
 */
export interface GeneralPricing {
  /** VAT, the same for every product. */
  ivaPct: number;
  roundingRule: RoundingRule;
  /** Default margin ("utilidad"), used when neither the product nor its category defines one. */
  marginPct: number;
}

/** Where the margin used for a product comes from. */
export type MarginSource = 'PRODUCT' | 'CATEGORY' | 'GENERAL';

/** The values that finally apply to one product. */
export interface ResolvedPricing {
  /** Discount of the product's supplier (0 when it has none). */
  discountPct: number;
  ivaPct: number;
  roundingRule: RoundingRule;
  marginPct: number;
  marginSource: MarginSource;
}

/** Result of a price calculation. Money is in integer pesos; percentages are fractions. */
export interface PriceBreakdown {
  costNet: number;
  costWithIva: number;
  salePrice: number;
  /** El precio con la utilidad ANTES del redondeo (en pesos), solo para explicar el cálculo en pantalla (B-21). */
  priceBeforeRounding: number;
  profitAmount: number;
  /** Profit over the cost with VAT. */
  profitPct: number | null;
  /** Profit over the sale price. */
  profitPctOnSale: number | null;
}

/** Business-rule error with a message that can be shown to the user (in Spanish). */
export class PricingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PricingError';
  }
}
