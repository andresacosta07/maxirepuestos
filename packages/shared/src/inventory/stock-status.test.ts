import { describe, expect, it } from 'vitest';
import {
  needsRestock,
  orderListQuerySchema,
  productFilterSchema,
  productUpdateSchema,
  purchaseOrderCreateSchema,
  purchaseOrderReceiveSchema,
  shortfall,
  stockStatus,
  suggestedOrderQuantity,
} from '../index';

describe('stockStatus', () => {
  it('classifies with minimum 2 and target 4 (LOW is strictly below the minimum)', () => {
    expect(stockStatus(0, 2, 4)).toBe('SOLD_OUT');
    expect(stockStatus(1, 2, 4)).toBe('LOW');
    expect(stockStatus(2, 2, 4)).toBe('SHORT');
    expect(stockStatus(3, 2, 4)).toBe('SHORT');
    expect(stockStatus(4, 2, 4)).toBe('OK');
    expect(stockStatus(10, 2, 4)).toBe('OK');
  });

  it('having exactly the minimum is not LOW: with minimum = target = 2, stock 2 is OK', () => {
    expect(stockStatus(1, 2, 2)).toBe('LOW');
    expect(stockStatus(2, 2, 2)).toBe('OK');
  });

  it('only SOLD_OUT and LOW need restock', () => {
    expect(needsRestock('SOLD_OUT')).toBe(true);
    expect(needsRestock('LOW')).toBe(true);
    expect(needsRestock('SHORT')).toBe(false);
    expect(needsRestock('OK')).toBe(false);
  });

  it('shortfall is what is missing to reach the target', () => {
    expect(shortfall(1, 4)).toBe(3);
    expect(shortfall(5, 4)).toBe(0);
  });
});

describe('suggestedOrderQuantity', () => {
  it('suggests the missing units to reach the target', () => {
    expect(suggestedOrderQuantity(0, 4, 0)).toBe(4);
    expect(suggestedOrderQuantity(1, 4, 0)).toBe(3);
  });

  it('discounts what is already on order', () => {
    expect(suggestedOrderQuantity(0, 4, 3)).toBe(1);
    expect(suggestedOrderQuantity(0, 4, 4)).toBe(0);
    expect(suggestedOrderQuantity(0, 4, 9)).toBe(0);
  });

  it('suggests at least 1 when nothing is on order', () => {
    expect(suggestedOrderQuantity(1, 1, 0)).toBe(1);
  });
});

describe('schemas for the target stock and purchasing', () => {
  it('product update accepts a target and filters by status', () => {
    expect(productUpdateSchema.safeParse({ targetStock: 5 }).success).toBe(true);
    expect(productUpdateSchema.safeParse({ targetStock: -1 }).success).toBe(false);
    expect(productFilterSchema.parse({ stockStatus: 'SOLD_OUT', onOrder: 'true' })).toMatchObject({ stockStatus: 'SOLD_OUT', onOrder: true });
    expect(productFilterSchema.safeParse({ stockStatus: 'BROKEN' }).success).toBe(false);
  });

  it('a purchase order needs a supplier and unique products', () => {
    const line = { productId: 'p1', quantity: 2 };
    expect(purchaseOrderCreateSchema.safeParse({ supplierId: 's1', lines: [line] }).success).toBe(true);
    expect(purchaseOrderCreateSchema.safeParse({ supplierId: 's1', lines: [] }).success).toBe(false);
    expect(purchaseOrderCreateSchema.safeParse({ supplierId: 's1', lines: [line, line] }).success).toBe(false);
    expect(purchaseOrderCreateSchema.safeParse({ supplierId: 's1', lines: [{ productId: 'p1', quantity: 0 }] }).success).toBe(false);
  });

  it('receiving needs positive whole quantities', () => {
    expect(purchaseOrderReceiveSchema.safeParse({ lines: [{ lineId: 'l1', quantity: 2 }] }).success).toBe(true);
    expect(purchaseOrderReceiveSchema.safeParse({ lines: [{ lineId: 'l1', quantity: 1.5 }] }).success).toBe(false);
  });

  it('order list query has defaults and rejects unknown status', () => {
    expect(orderListQuerySchema.parse({})).toMatchObject({ page: 1, pageSize: 25 });
    expect(orderListQuerySchema.safeParse({ status: 'LOST' }).success).toBe(false);
  });
});
