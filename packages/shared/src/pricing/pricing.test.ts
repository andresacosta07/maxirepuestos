import { describe, expect, it } from 'vitest';
import {
  PricingError,
  applyChangeToRuleSet,
  applyRuleChangeSchema,
  calculatePrice,
  planRuleChange,
  priceProduct,
  resolvePricing,
  roundPrice,
  ruleChangeSchema,
  scopeOfChange,
  type GeneralPricing,
  type PlanProduct,
  type RuleSet,
} from './index';

const GENERAL: GeneralPricing = { ivaPct: 0.19, roundingRule: 'NEAREST_1000', marginPct: 0.45 };
const RULES: RuleSet = { general: GENERAL, supplierDiscounts: {}, categoryMargins: {} };

const product = (over: Partial<PlanProduct> = {}): PlanProduct => ({
  id: 'p1',
  supplierId: null,
  categoryId: 'c1',
  costGross: 300000,
  salePrice: 0,
  ownMarginPct: null,
  ...over,
});

describe('roundPrice', () => {
  it('rounds to the nearest 1000, halves up', () => {
    expect(roundPrice(517650, 'NEAREST_1000')).toBe(518000);
    expect(roundPrice(518500, 'NEAREST_1000')).toBe(519000);
    expect(roundPrice(517499, 'NEAREST_1000')).toBe(517000);
  });

  it('supports 50, 100 and none', () => {
    expect(roundPrice(517625, 'NEAREST_50')).toBe(517650);
    expect(roundPrice(517650, 'NEAREST_100')).toBe(517700);
    expect(roundPrice(517650.4, 'NONE')).toBe(517650);
  });

  it('ignores floating-point noise', () => {
    expect(roundPrice(518499.99999999994, 'NEAREST_1000')).toBe(519000);
  });
});

describe('calculatePrice (the single rule)', () => {
  const base = { discountPct: 0, ivaPct: 0.19, marginPct: 0.45, roundingRule: 'NONE' } as const;

  it('gross x (1 - discount) x (1 + VAT) x (1 + margin)', () => {
    const price = calculatePrice({ ...base, costGross: 300000 });
    expect(price.costNet).toBe(300000);
    expect(price.costWithIva).toBe(357000);
    expect(price.salePrice).toBe(517650);
    expect(price.profitAmount).toBe(160650);
  });

  it('applies the discount before the VAT', () => {
    const price = calculatePrice({ ...base, costGross: 133900, discountPct: 0.15, roundingRule: 'NEAREST_1000' });
    expect(price.costNet).toBe(113815);
    expect(price.costWithIva).toBe(135440);
    expect(price.salePrice).toBe(196000);
  });

  it('works without discount and with 0 % VAT', () => {
    expect(calculatePrice({ ...base, costGross: 100000, ivaPct: 0 }).salePrice).toBe(145000);
  });

  it('reports the profit over cost and over the sale price', () => {
    const price = calculatePrice({ ...base, costGross: 100000, marginPct: 1, ivaPct: 0 });
    expect(price.salePrice).toBe(200000);
    expect(price.profitPct).toBe(1);
    expect(price.profitPctOnSale).toBe(0.5);
  });

  it('rejects missing or invalid values with a clear message', () => {
    expect(() => calculatePrice({ ...base, costGross: null })).toThrow(PricingError);
    expect(() => calculatePrice({ ...base, costGross: -1 })).toThrow(/negativo/);
    expect(() => calculatePrice({ ...base, costGross: 100, discountPct: 1.5 })).toThrow(/descuento/);
    expect(() => calculatePrice({ ...base, costGross: 100, ivaPct: -0.1 })).toThrow(/IVA/);
    expect(() => calculatePrice({ ...base, costGross: 100, marginPct: -0.1 })).toThrow(/utilidad/);
  });
});

describe('resolvePricing', () => {
  it('margin: the product own > the category > the general one', () => {
    expect(resolvePricing({ ownMarginPct: 0.6, categoryMarginPct: 0.5, general: GENERAL })).toMatchObject({ marginPct: 0.6, marginSource: 'PRODUCT' });
    expect(resolvePricing({ ownMarginPct: null, categoryMarginPct: 0.5, general: GENERAL })).toMatchObject({ marginPct: 0.5, marginSource: 'CATEGORY' });
    expect(resolvePricing({ ownMarginPct: null, categoryMarginPct: null, general: GENERAL })).toMatchObject({ marginPct: 0.45, marginSource: 'GENERAL' });
  });

  it('a margin of 0 % is a real value, not "missing"', () => {
    expect(resolvePricing({ ownMarginPct: 0, categoryMarginPct: 0.5, general: GENERAL })).toMatchObject({ marginPct: 0, marginSource: 'PRODUCT' });
    expect(resolvePricing({ ownMarginPct: null, categoryMarginPct: 0, general: GENERAL })).toMatchObject({ marginPct: 0, marginSource: 'CATEGORY' });
  });

  it('discount comes from the supplier (0 without one); VAT and rounding are always the general ones', () => {
    const r = resolvePricing({ ownMarginPct: null, supplierDiscountPct: 0.15, general: GENERAL });
    expect(r).toMatchObject({ discountPct: 0.15, ivaPct: 0.19, roundingRule: 'NEAREST_1000' });
    expect(resolvePricing({ ownMarginPct: null, general: GENERAL }).discountPct).toBe(0);
  });
});

describe('priceProduct', () => {
  it('uses the category margin and the supplier discount from the rule set', () => {
    const rules: RuleSet = { ...RULES, supplierDiscounts: { s1: 0.15 }, categoryMargins: { c1: 0.5 } };
    const { resolved, price } = priceProduct(product({ supplierId: 's1', costGross: 133900 }), rules);
    expect(resolved).toMatchObject({ discountPct: 0.15, marginPct: 0.5, marginSource: 'CATEGORY' });
    expect(price.salePrice).toBe(Math.round((133900 * 0.85 * 1.19 * 1.5) / 1000) * 1000);
  });

  it('a product without cost cannot be priced', () => {
    expect(() => priceProduct(product({ costGross: null }), RULES)).toThrow(PricingError);
  });
});

describe('applyChangeToRuleSet', () => {
  it('changes only the given general values', () => {
    const after = applyChangeToRuleSet(RULES, { type: 'GENERAL', changes: { ivaPct: 0.16 } });
    expect(after.general).toEqual({ ivaPct: 0.16, roundingRule: 'NEAREST_1000', marginPct: 0.45 });
    expect(RULES.general.ivaPct).toBe(0.19); // the original is untouched
  });

  it('sets and removes a category margin and a supplier discount', () => {
    const withCat = applyChangeToRuleSet(RULES, { type: 'CATEGORY', id: 'c1', marginPct: 0.5 });
    expect(withCat.categoryMargins).toEqual({ c1: 0.5 });
    expect(applyChangeToRuleSet(withCat, { type: 'CATEGORY', id: 'c1', marginPct: null }).categoryMargins).toEqual({});

    const withSup = applyChangeToRuleSet(RULES, { type: 'SUPPLIER', id: 's1', discountPct: 0 });
    expect(withSup.supplierDiscounts).toEqual({ s1: 0 });
    expect(applyChangeToRuleSet(withSup, { type: 'SUPPLIER', id: 's1', discountPct: null }).supplierDiscounts).toEqual({});
  });

  it('scopeOfChange says which products a change can touch', () => {
    expect(scopeOfChange({ type: 'GENERAL', changes: { ivaPct: 0.2 } })).toEqual({ type: 'ALL' });
    expect(scopeOfChange({ type: 'RECALCULATE' })).toEqual({ type: 'ALL' });
    expect(scopeOfChange({ type: 'CATEGORY', id: 'c1', marginPct: 0.5 })).toEqual({ type: 'CATEGORY', id: 'c1' });
    expect(scopeOfChange({ type: 'SUPPLIER', id: 's1', discountPct: 0.1 })).toEqual({ type: 'SUPPLIER', id: 's1' });
  });
});

describe('planRuleChange', () => {
  const products: PlanProduct[] = [
    product({ id: 'follows', categoryId: 'c1' }),
    product({ id: 'own', categoryId: 'c1', ownMarginPct: 0.6 }),
    product({ id: 'other', categoryId: 'c2' }),
  ];
  const after = (change: Parameters<typeof applyChangeToRuleSet>[1]) => applyChangeToRuleSet(RULES, change);

  it('a category margin only recalculates the products that follow it', () => {
    const plan = planRuleChange(products, RULES, after({ type: 'CATEGORY', id: 'c1', marginPct: 0.5 }));
    expect(plan.changes.map((c) => c.productId)).toEqual(['follows']);
    expect(plan.unaffectedCount).toBe(2);
    expect(plan.changes[0]?.after.salePrice).toBe(536000); // 357000 x 1.5 = 535500 -> 536000
  });

  it('the general VAT affects every product', () => {
    const plan = planRuleChange(products, RULES, after({ type: 'GENERAL', changes: { ivaPct: 0.16 } }));
    expect(plan.changes).toHaveLength(3);
  });

  it('the general margin does not touch products with their own margin or a category margin', () => {
    const rules: RuleSet = { ...RULES, categoryMargins: { c2: 0.4 } };
    const plan = planRuleChange(products, rules, applyChangeToRuleSet(rules, { type: 'GENERAL', changes: { marginPct: 0.5 } }));
    expect(plan.changes.map((c) => c.productId)).toEqual(['follows']);
  });

  it('a supplier discount only touches that supplier products', () => {
    const list = [product({ id: 'a', supplierId: 's1' }), product({ id: 'b', supplierId: 's2' }), product({ id: 'c' })];
    const plan = planRuleChange(list, RULES, after({ type: 'SUPPLIER', id: 's1', discountPct: 0.1 }));
    expect(plan.changes.map((c) => c.productId)).toEqual(['a']);
  });

  it('flags price changes against the stored price and skips products that cannot be priced', () => {
    const list = [product({ id: 'same', salePrice: 536000 }), product({ id: 'nocost', costGross: null })];
    const plan = planRuleChange(list, RULES, after({ type: 'CATEGORY', id: 'c1', marginPct: 0.5 }));
    expect(plan.changes[0]).toMatchObject({ productId: 'same', priceChanged: false });
    expect(plan.skipped).toEqual([{ productId: 'nocost', reason: expect.stringContaining('precio bruto') }]);
  });

  it('force recalculates everything even if no value changed', () => {
    const plan = planRuleChange(products, RULES, RULES, { force: true });
    expect(plan.changes).toHaveLength(3);
    expect(planRuleChange(products, RULES, RULES).changes).toHaveLength(0);
  });
});

describe('rule change schemas', () => {
  it('accepts the four kinds of change', () => {
    expect(ruleChangeSchema.safeParse({ type: 'GENERAL', changes: { marginPct: 0.5 } }).success).toBe(true);
    expect(ruleChangeSchema.safeParse({ type: 'CATEGORY', id: 'c1', marginPct: null }).success).toBe(true);
    expect(ruleChangeSchema.safeParse({ type: 'SUPPLIER', id: 's1', discountPct: 0.15 }).success).toBe(true);
    expect(ruleChangeSchema.safeParse({ type: 'RECALCULATE' }).success).toBe(true);
  });

  it('rejects empty general changes, unknown kinds and out-of-range values', () => {
    expect(ruleChangeSchema.safeParse({ type: 'GENERAL', changes: {} }).success).toBe(false);
    expect(ruleChangeSchema.safeParse({ type: 'PRODUCT', id: 'p1' }).success).toBe(false);
    expect(ruleChangeSchema.safeParse({ type: 'SUPPLIER', id: 's1', discountPct: 1.5 }).success).toBe(false);
    expect(ruleChangeSchema.safeParse({ type: 'GENERAL', changes: { ivaPct: 0.19, unknown: 1 } }).success).toBe(false);
  });

  it('apply needs the preview hash', () => {
    const body = { type: 'CATEGORY', id: 'c1', marginPct: 0.5 };
    expect(applyRuleChangeSchema.safeParse(body).success).toBe(false);
    expect(applyRuleChangeSchema.safeParse({ ...body, expectedHash: 'a'.repeat(64) }).success).toBe(true);
  });
});

describe('precio antes del redondeo (B-21)', () => {
  it('la pantalla de configuración muestra el paso «+ utilidad» con el valor exacto del motor, sin partir de un costo ya redondeado', () => {
    // 100.333 × 1,19 = 119.396,27 (el costo con IVA guardado es 119.396) × 1,45 = 173.124,59 → 173.125; redondeado: 173.000.
    const result = calculatePrice({ costGross: 100_333, discountPct: 0, ivaPct: 0.19, marginPct: 0.45, roundingRule: 'NEAREST_1000' });
    expect(result.priceBeforeRounding).toBe(173_125);
    expect(Math.round(result.costWithIva * 1.45)).toBe(173_124); // lo que calculaba antes la pantalla: un peso distinto
    expect(result.salePrice).toBe(173_000);
  });
});
