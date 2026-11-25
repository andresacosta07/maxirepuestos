import { describe, expect, it } from 'vitest';
import {
  StockError,
  bulkStockMinSchema,
  buildSearchText,
  computeMovement,
  formatSku,
  productCreateSchema,
  productListQuerySchema,
  productUpdateSchema,
  searchTerms,
  stockMovementCreateSchema,
} from './index';

describe('computeMovement (kardex)', () => {
  it('adds on IN and ADJUST_IN, subtracts on OUT and ADJUST_OUT', () => {
    expect(computeMovement(5, 'IN', 3)).toEqual({ signedDelta: 3, stockAfter: 8 });
    expect(computeMovement(5, 'ADJUST_IN', 1)).toEqual({ signedDelta: 1, stockAfter: 6 });
    expect(computeMovement(5, 'OUT', 2)).toEqual({ signedDelta: -2, stockAfter: 3 });
    expect(computeMovement(5, 'ADJUST_OUT', 5)).toEqual({ signedDelta: -5, stockAfter: 0 });
  });

  it('never lets stock go negative', () => {
    expect(() => computeMovement(2, 'OUT', 3)).toThrow(StockError);
    expect(() => computeMovement(0, 'ADJUST_OUT', 1)).toThrow(/Stock insuficiente/);
  });

  it('rejects a second OUT that would overdraw after a first valid one', () => {
    const first = computeMovement(3, 'OUT', 2);
    expect(first.stockAfter).toBe(1);
    expect(() => computeMovement(first.stockAfter, 'OUT', 2)).toThrow(StockError);
  });

  it('rejects zero, negative and fractional quantities', () => {
    expect(() => computeMovement(5, 'IN', 0)).toThrow(StockError);
    expect(() => computeMovement(5, 'IN', -1)).toThrow(StockError);
    expect(() => computeMovement(5, 'IN', 1.5)).toThrow(StockError);
  });
});

describe('sku and search helpers', () => {
  it('formats the SKU with 6 digits', () => {
    expect(formatSku('AMO', 123)).toBe('AMO-000123');
    expect(formatSku('ROT', 1)).toBe('ROT-000001');
  });

  it('builds search text without accents or case', () => {
    expect(buildSearchText(['AMO-000001', 'Rótula SUPERIOR', null, undefined, 'Chevrolet'])).toBe('amo-000001 rotula superior chevrolet');
  });

  it('splits terms and drops LIKE wildcards', () => {
    expect(searchTerms('  Rótula  jeta ')).toEqual(['rotula', 'jeta']);
    expect(searchTerms('100%_x')).toEqual(['100', 'x']);
    expect(searchTerms('a b c d e f g h i j')).toHaveLength(8);
  });
});

describe('inventory schemas', () => {
  it('product create: required fields, unknown fields rejected', () => {
    const base = { categoryId: 'c1', brandId: 'b1', manufacturerRef: 'X-1', applicationText: 'Spark GT' };
    expect(productCreateSchema.safeParse(base).success).toBe(true);
    expect(productCreateSchema.safeParse({ ...base, stockOnHand: 99 }).success).toBe(false);
    expect(productCreateSchema.safeParse({ ...base, costGross: -5 }).success).toBe(false);
    expect(productCreateSchema.safeParse({ ...base, initialStock: 1.5 }).success).toBe(false);
  });

  it('product update cannot set stock directly and needs a change', () => {
    expect(productUpdateSchema.safeParse({}).success).toBe(false);
    expect(productUpdateSchema.safeParse({ stockOnHand: 5 }).success).toBe(false);
    expect(productUpdateSchema.safeParse({ marginPct: null }).success).toBe(true); // follows the settings again
    expect(productUpdateSchema.safeParse({ marginPct: 0.5 }).success).toBe(true);
    expect(productUpdateSchema.safeParse({ marginPct: -1 }).success).toBe(false);
    expect(productUpdateSchema.safeParse({ ivaPct: 0.19 }).success).toBe(false); // VAT is only in the settings
    expect(productUpdateSchema.safeParse({ discountPct: 0.1 }).success).toBe(false); // the discount comes from the supplier
  });

  it('manual movements: no INITIAL, reason required, positive quantity', () => {
    const ok = { productId: 'p1', type: 'OUT', quantity: 2, reason: 'Venta mostrador' };
    expect(stockMovementCreateSchema.safeParse(ok).success).toBe(true);
    expect(stockMovementCreateSchema.safeParse({ ...ok, type: 'INITIAL' }).success).toBe(false);
    expect(stockMovementCreateSchema.safeParse({ ...ok, reason: '  ' }).success).toBe(false);
    expect(stockMovementCreateSchema.safeParse({ ...ok, quantity: 0 }).success).toBe(false);
  });

  it('list query coerces strings and applies defaults and limits', () => {
    const parsed = productListQuerySchema.parse({ page: '2', lowStock: 'true', minPrice: '1000' });
    expect(parsed).toMatchObject({ page: 2, pageSize: 50, sort: 'sku', dir: 'asc', lowStock: true, minPrice: 1000 });
    expect(productListQuerySchema.safeParse({ sort: 'passwordHash' }).success).toBe(false);
    expect(productListQuerySchema.safeParse({ pageSize: '5000' }).success).toBe(false);
  });

  it('bulk edits need ids or a narrowing filter', () => {
    expect(bulkStockMinSchema.safeParse({ filter: {}, stockMin: 2 }).success).toBe(false);
    expect(bulkStockMinSchema.safeParse({ filter: { includeInactive: true }, stockMin: 2 }).success).toBe(false);
    expect(bulkStockMinSchema.safeParse({ filter: { categoryId: 'c1' }, stockMin: 2 }).success).toBe(true);
    expect(bulkStockMinSchema.safeParse({ filter: { ids: ['p1'] }, stockMin: 2 }).success).toBe(true);
  });
});
