import { describe, expect, it } from 'vitest';
import { LotError, arrivalEffect, fifoTake, pricingLot, unitCostOf, type LotView } from './lots';

describe('arrivalEffect (aviso al recibir)', () => {
  it('sube, igual, baja con stock y baja agotado', () => {
    expect(arrivalEffect({ currentCostGross: 100, newCostGross: 120, stockOnHand: 3 })).toBe('up');
    expect(arrivalEffect({ currentCostGross: 100, newCostGross: 100, stockOnHand: 3 })).toBe('same');
    expect(arrivalEffect({ currentCostGross: 100, newCostGross: 90, stockOnHand: 3 })).toBe('down-later');
    expect(arrivalEffect({ currentCostGross: 100, newCostGross: 90, stockOnHand: 0 })).toBe('down-now');
  });

  it('un producto sin costo toma el que llega', () => {
    expect(arrivalEffect({ currentCostGross: null, newCostGross: 90, stockOnHand: 2 })).toBe('up');
  });
});

const lot = (id: string, day: number, quantityLeft: number, costWithIva: number | null): LotView => ({
  id,
  createdAt: new Date(Date.UTC(2026, 11, day)),
  quantityLeft,
  costGross: costWithIva === null ? null : costWithIva,
  costWithIva,
});

describe('fifoTake (primero en entrar, primero en salir)', () => {
  it('toma del lote más antiguo y sigue con el siguiente', () => {
    const lots = [lot('nuevo', 10, 4, 120), lot('viejo', 1, 2, 100)];
    expect(fifoTake(lots, 3)).toEqual([
      { lotId: 'viejo', quantity: 2, costWithIva: 100 },
      { lotId: 'nuevo', quantity: 1, costWithIva: 120 },
    ]);
  });

  it('se salta los lotes vacíos', () => {
    expect(fifoTake([lot('a', 1, 0, 100), lot('b', 2, 1, 110)], 1)).toEqual([{ lotId: 'b', quantity: 1, costWithIva: 110 }]);
  });

  it('falla si los lotes no alcanzan', () => {
    expect(() => fifoTake([lot('a', 1, 1, 100)], 2)).toThrow(LotError);
  });
});

describe('unitCostOf', () => {
  it('un solo lote: su costo', () => {
    expect(unitCostOf([{ lotId: 'a', quantity: 3, costWithIva: 100 }])).toBe(100);
  });

  it('dos lotes: el promedio de las unidades, redondeado', () => {
    // 2 × 100 + 1 × 121 = 321 / 3 = 107
    expect(
      unitCostOf([
        { lotId: 'a', quantity: 2, costWithIva: 100 },
        { lotId: 'b', quantity: 1, costWithIva: 121 },
      ]),
    ).toBe(107);
  });

  it('una unidad de un lote sin costo deja la línea sin costo', () => {
    expect(
      unitCostOf([
        { lotId: 'a', quantity: 1, costWithIva: null },
        { lotId: 'b', quantity: 1, costWithIva: 100 },
      ]),
    ).toBeNull();
  });
});

describe('pricingLot (qué lote fija el precio de venta)', () => {
  it('si el proveedor SUBE, manda el lote nuevo (más caro) aunque quede stock viejo', () => {
    expect(pricingLot([lot('viejo', 1, 2, 100), lot('nuevo', 5, 4, 120)])?.id).toBe('nuevo');
  });

  it('si el proveedor BAJA, se mantiene el lote viejo (más caro) mientras tenga unidades', () => {
    expect(pricingLot([lot('viejo', 1, 2, 120), lot('nuevo', 5, 4, 100)])?.id).toBe('viejo');
  });

  it('cuando se acaba el lote caro, el precio pasa al siguiente', () => {
    expect(pricingLot([lot('viejo', 1, 0, 120), lot('nuevo', 5, 4, 100)])?.id).toBe('nuevo');
  });

  it('a igual costo manda el más nuevo; sin lotes con unidades y costo no hay lote', () => {
    expect(pricingLot([lot('a', 1, 1, 100), lot('b', 2, 1, 100)])?.id).toBe('b');
    expect(pricingLot([lot('a', 1, 0, 100), lot('b', 2, 3, null)])).toBeNull();
  });
});
