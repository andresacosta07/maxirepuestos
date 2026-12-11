import { describe, expect, it } from 'vitest';
import { freightIva, invoiceTotals, unitCostSteps } from './invoice';

// La factura FEM 482440 de ABIN (10/12/2026): 7 renglones con 20 % de descuento, flete 32.000, IVA 19 %, total 842.806.
const ABIN = [
  { quantity: 1, costGross: 103140, discountPct: 0.2 },
  { quantity: 1, costGross: 75450, discountPct: 0.2 },
  { quantity: 1, costGross: 103140, discountPct: 0.2 },
  { quantity: 1, costGross: 75450, discountPct: 0.2 },
  { quantity: 4, costGross: 76900, discountPct: 0.2 },
  { quantity: 1, costGross: 41710, discountPct: 0.2 },
  { quantity: 3, costGross: 46270, discountPct: 0.2 },
];

describe('invoiceTotals (la cuenta de la factura del proveedor)', () => {
  it('da exactamente la factura de ABIN', () => {
    expect(invoiceTotals(ABIN, 32000, 0.19)).toEqual({ gross: 845300, discount: 169060, subtotal: 676240, freight: 32000, iva: 134566, total: 842806 });
  });

  it('sin flete, el IVA es solo el de la mercancía', () => {
    expect(invoiceTotals(ABIN, 0, 0.19)).toEqual({ gross: 845300, discount: 169060, subtotal: 676240, freight: 0, iva: 128486, total: 804726 });
  });

  it('el flete paga IVA', () => {
    expect(freightIva(32000, 0.19)).toBe(6080);
  });
});

describe('unitCostSteps', () => {
  it('amortiguador de 103.140 con 20 %: descuento, neto, IVA y con IVA por unidad', () => {
    expect(unitCostSteps(103140, 0.2, 0.19)).toEqual({ discount: 20628, net: 82512, iva: 15677, withIva: 98189 });
  });
});
