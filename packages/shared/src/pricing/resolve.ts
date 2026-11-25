import type { GeneralPricing, ResolvedPricing } from './types';

export interface PricingInputs {
  /** The product's own margin; null = it follows its category / the general margin. */
  ownMarginPct: number | null;
  /** The category's margin, if it has one. */
  categoryMarginPct?: number | null;
  /** The supplier's discount, if the product has a supplier that defines one. */
  supplierDiscountPct?: number | null;
  general: GeneralPricing;
}

/**
 * Decides every value of one product:
 *  - margin: the product's own > its category's > the general one;
 *  - discount: the supplier's (0 without supplier);
 *  - VAT and rounding: always the general ones (same for every product).
 */
export function resolvePricing(inputs: PricingInputs): ResolvedPricing {
  const { ownMarginPct, categoryMarginPct, supplierDiscountPct, general } = inputs;

  const margin =
    ownMarginPct !== null
      ? { value: ownMarginPct, source: 'PRODUCT' as const }
      : categoryMarginPct !== null && categoryMarginPct !== undefined
        ? { value: categoryMarginPct, source: 'CATEGORY' as const }
        : { value: general.marginPct, source: 'GENERAL' as const };

  return {
    discountPct: supplierDiscountPct ?? 0,
    ivaPct: general.ivaPct,
    roundingRule: general.roundingRule,
    marginPct: margin.value,
    marginSource: margin.source,
  };
}
