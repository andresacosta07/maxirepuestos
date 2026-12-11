import { describe, expect, it } from 'vitest';
import type { RulesResponse } from '../../lib/types';
import { arrivalMessage, arrivalPreview, type ArrivalItem } from './arrivalPrice';

const rules: RulesResponse = {
  general: { ivaPct: 0.19, roundingRule: 'NEAREST_1000', marginPct: 0.45 },
  suppliers: [{ supplierId: 'abin', name: 'ABIN', discountPct: 0.2 }],
  categories: [],
};
// Bruto 100.000 con 20 % de ABIN: neto 80.000, con IVA 95.200, venta 138.000.
const item: ArrivalItem = { supplierId: 'abin', categoryId: 'amo', ownMarginPct: null, currentCostGross: 100000, salePrice: 138000, stockOnHand: 2 };

describe('arrivalPreview / arrivalMessage', () => {
  it('aplica el descuento del proveedor, el IVA y la utilidad al precio bruto de la factura', () => {
    expect(arrivalPreview(rules, item, 120000)).toEqual({ effect: 'up', costWithIva: 114240, newPrice: 166000, discountPct: 0.2, ivaPct: 0.19 });
  });

  it('avisa si sube, si es igual y si baja con o sin stock', () => {
    const say = (costGross: number, stockOnHand = 2) => {
      const it = { ...item, stockOnHand };
      return arrivalMessage(arrivalPreview(rules, it, costGross)!, it).replace(/\s/g, ' ');
    };
    expect(say(120000)).toBe('Subió: todo el stock pasa de $ 138.000 a $ 166.000.');
    expect(say(100000)).toBe('Mismo precio: no cambia nada.');
    expect(say(90000)).toBe('Bajó: se sigue vendiendo a $ 138.000 hasta que se vendan las 2 unidades que hay; luego pasa a $ 124.000.');
    expect(say(90000, 0)).toBe('Bajó y no había stock: el precio pasa a $ 124.000.');
    expect(say(120000, 0)).toBe('Subió: el precio pasa de $ 138.000 a $ 166.000.');
  });

  it('si por el redondeo el precio de venta no cambia, no dice «pasa de X a X»', () => {
    const say = (costGross: number) => arrivalMessage(arrivalPreview(rules, item, costGross)!, item).replace(/\s/g, ' ');
    // Bruto 100.100 → con IVA 95.295 → venta 138.178 → 138.000 (igual que hoy).
    expect(say(100100)).toBe('Subió el costo, pero con el redondeo el precio de venta sigue en $ 138.000.');
    expect(say(99900)).toBe('Bajó el costo, pero con el redondeo el precio de venta sigue en $ 138.000.');
  });

  it('sin configuración o sin precio bruto válido no hay vista previa', () => {
    expect(arrivalPreview(undefined, item, 100000)).toBeNull();
    expect(arrivalPreview(rules, item, 0)).toBeNull();
  });
});
