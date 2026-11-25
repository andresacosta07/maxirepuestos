import { calculatePrice } from './calculate';
import { resolvePricing } from './resolve';
import type { RuleChange } from './schemas';
import { PricingError, type GeneralPricing, type PriceBreakdown, type ResolvedPricing } from './types';

/** The minimum a product needs to be priced. */
export interface PlanProduct {
  id: string;
  supplierId: string | null;
  categoryId: string;
  costGross: number | null;
  /** Current stored sale price. */
  salePrice: number;
  /** The product's own margin; null = follows the settings. */
  ownMarginPct: number | null;
}

/** The whole configuration: the general values plus the supplier discounts and the category margins. */
export interface RuleSet {
  general: GeneralPricing;
  supplierDiscounts: Record<string, number>;
  categoryMargins: Record<string, number>;
}

export function resolveProduct(product: PlanProduct, rules: RuleSet): ResolvedPricing {
  return resolvePricing({
    ownMarginPct: product.ownMarginPct,
    categoryMarginPct: rules.categoryMargins[product.categoryId],
    supplierDiscountPct: product.supplierId === null ? undefined : rules.supplierDiscounts[product.supplierId],
    general: rules.general,
  });
}

/** Prices a product with the given rules. Throws PricingError when it cannot be priced. */
export function priceProduct(product: PlanProduct, rules: RuleSet): { resolved: ResolvedPricing; price: PriceBreakdown } {
  const resolved = resolveProduct(product, rules);
  const price = calculatePrice({
    costGross: product.costGross,
    discountPct: resolved.discountPct,
    ivaPct: resolved.ivaPct,
    marginPct: resolved.marginPct,
    roundingRule: resolved.roundingRule,
  });
  return { resolved, price };
}

/** The configuration as it would be after applying `change` (the original is not modified). */
export function applyChangeToRuleSet(before: RuleSet, change: RuleChange): RuleSet {
  switch (change.type) {
    case 'GENERAL':
      return { ...before, general: { ...before.general, ...change.changes } };
    case 'CATEGORY': {
      const categoryMargins = { ...before.categoryMargins };
      if (change.marginPct === null) delete categoryMargins[change.id];
      else categoryMargins[change.id] = change.marginPct;
      return { ...before, categoryMargins };
    }
    case 'SUPPLIER': {
      const supplierDiscounts = { ...before.supplierDiscounts };
      if (change.discountPct === null) delete supplierDiscounts[change.id];
      else supplierDiscounts[change.id] = change.discountPct;
      return { ...before, supplierDiscounts };
    }
    case 'RECALCULATE':
      return before;
  }
}

/** Which products a change can affect (the database filter is built from this). */
export type ChangeScope = { type: 'ALL' } | { type: 'CATEGORY'; id: string } | { type: 'SUPPLIER'; id: string };

export function scopeOfChange(change: RuleChange): ChangeScope {
  switch (change.type) {
    case 'CATEGORY':
      return { type: 'CATEGORY', id: change.id };
    case 'SUPPLIER':
      return { type: 'SUPPLIER', id: change.id };
    default:
      return { type: 'ALL' };
  }
}

export interface PlannedChange {
  productId: string;
  beforeSalePrice: number;
  after: PriceBreakdown;
  priceChanged: boolean;
}

export interface SkippedProduct {
  productId: string;
  reason: string;
}

export interface RuleChangePlan {
  changes: PlannedChange[];
  skipped: SkippedProduct[];
  unaffectedCount: number;
}

const sameResolved = (a: ResolvedPricing, b: ResolvedPricing): boolean =>
  a.discountPct === b.discountPct && a.ivaPct === b.ivaPct && a.roundingRule === b.roundingRule && a.marginPct === b.marginPct;

/**
 * Decides which products a change affects: ONLY those whose resolved values differ
 * (e.g. a category margin does not touch products that have their own margin).
 * With `force` every product is recalculated (used to refresh all prices with the current configuration).
 */
export function planRuleChange(products: readonly PlanProduct[], before: RuleSet, after: RuleSet, options: { force?: boolean } = {}): RuleChangePlan {
  const plan: RuleChangePlan = { changes: [], skipped: [], unaffectedCount: 0 };

  for (const product of products) {
    if (!options.force && sameResolved(resolveProduct(product, before), resolveProduct(product, after))) {
      plan.unaffectedCount += 1;
      continue;
    }

    try {
      const { price } = priceProduct(product, after);
      plan.changes.push({
        productId: product.id,
        beforeSalePrice: product.salePrice,
        after: price,
        priceChanged: price.salePrice !== product.salePrice,
      });
    } catch (error) {
      if (!(error instanceof PricingError)) throw error;
      plan.skipped.push({ productId: product.id, reason: error.message });
    }
  }

  return plan;
}
