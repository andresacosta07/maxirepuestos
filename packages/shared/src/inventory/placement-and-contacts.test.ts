import { describe, expect, it } from 'vitest';
import { purchaseOrderReceiveSchema } from '../purchasing/schemas';
import { missingPlacement, productCreateSchema, supplierCreateSchema, toUpper } from './index';

const supplier = { name: 'abin', email: 'Ventas@Abin.com', phone: '300 123 4567', contactName: 'Juan Pérez' };

describe('capitals', () => {
  it('toUpper keeps accents and the ñ', () => {
    expect(toUpper('rótula inferior ñandú')).toBe('RÓTULA INFERIOR ÑANDÚ');
  });

  it('a product reference and application are saved in capitals', () => {
    const r = productCreateSchema.parse({ categoryId: 'c1', brandId: 'b1', manufacturerRef: 'cv19-5887', applicationText: 'Chevrolet spark gt' });
    expect(r.manufacturerRef).toBe('CV19-5887');
    expect(r.applicationText).toBe('CHEVROLET SPARK GT');
  });
});

describe('suppliers', () => {
  it('asks for e-mail, name, phone and representative, and saves the name in capitals', () => {
    expect(supplierCreateSchema.parse(supplier)).toMatchObject({ name: 'ABIN', email: 'ventas@abin.com' });
    for (const key of ['name', 'email', 'phone', 'contactName'] as const) {
      const { [key]: _omitted, ...rest } = supplier;
      expect(supplierCreateSchema.safeParse(rest).success).toBe(false);
    }
  });

  it('rejects an invalid e-mail or phone', () => {
    expect(supplierCreateSchema.safeParse({ ...supplier, email: 'sin-arroba' }).success).toBe(false);
    expect(supplierCreateSchema.safeParse({ ...supplier, email: 'a@b' }).success).toBe(false);
    expect(supplierCreateSchema.safeParse({ ...supplier, phone: '12ab' }).success).toBe(false);
    expect(supplierCreateSchema.safeParse({ ...supplier, phone: '123' }).success).toBe(false);
  });
});

describe('position and side by category', () => {
  it('names what the category requires and is still empty', () => {
    expect(missingPlacement({ requiresPosition: true, requiresSide: true }, {})).toEqual(['la posición', 'el lado']);
    expect(missingPlacement({ requiresPosition: true, requiresSide: false }, { positionId: 'p1' })).toEqual([]);
    expect(missingPlacement({ requiresPosition: false, requiresSide: true }, { positionId: 'p1', sideId: null })).toEqual(['el lado']);
    expect(missingPlacement({ requiresPosition: false, requiresSide: false }, {})).toEqual([]);
  });
});

describe('receiving an order', () => {
  it('accepts more than ordered, zero with "closeRest", and rejects an empty action', () => {
    expect(purchaseOrderReceiveSchema.safeParse({ lines: [{ lineId: 'l1', quantity: 5 }] }).success).toBe(true);
    expect(purchaseOrderReceiveSchema.safeParse({ lines: [{ lineId: 'l1', quantity: 0, closeRest: true }] }).success).toBe(true);
    expect(purchaseOrderReceiveSchema.safeParse({ lines: [{ lineId: 'l1', quantity: 0 }] }).success).toBe(false);
    expect(purchaseOrderReceiveSchema.safeParse({ lines: [{ lineId: 'l1', quantity: -1 }] }).success).toBe(false);
    // a product that arrived without being in the order is enough by itself; duplicates are rejected
    expect(purchaseOrderReceiveSchema.safeParse({ extraLines: [{ productId: 'p1', quantity: 2 }] }).success).toBe(true);
    expect(
      purchaseOrderReceiveSchema.safeParse({
        extraLines: [
          { productId: 'p1', quantity: 2 },
          { productId: 'p1', quantity: 1 },
        ],
      }).success,
    ).toBe(false);
    expect(purchaseOrderReceiveSchema.safeParse({}).success).toBe(false);
  });
});
