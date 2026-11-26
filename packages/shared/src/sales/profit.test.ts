import { describe, expect, it } from 'vitest';
import { saleProfit, savedSaleProfit, totalProfit } from './profit';

describe('utilidad de una venta (fórmula única, M-11)', () => {
  const sale = {
    lines: [
      { type: 'PRODUCT', quantity: 2, unitPrice: 150_000, lineTotal: 300_000, unitCost: 119_000 }, // gana 31.000 × 2
      { type: 'PRODUCT', quantity: 1, unitPrice: 50_000, lineTotal: 50_000, unitCost: null }, // sin costo: cuenta todo
      { type: 'USED_PART', quantity: 1, unitPrice: 40_000, lineTotal: 40_000, unitCost: null },
      { type: 'LABOR', quantity: 1, unitPrice: 80_001, lineTotal: 80_001, unitCost: null },
    ],
    laborTotal: 80_001,
    mechanicTotal: 40_000, // el peso impar se queda en el taller
    commission: 12_000,
  };

  it('repuestos sobre su costo + repuestos de segunda + mano de obra del taller − comisión', () => {
    expect(savedSaleProfit(sale)).toEqual({
      productsProfit: 62_000 + 50_000,
      usedParts: 40_000,
      laborShop: 40_001,
      commission: 12_000,
      gross: 192_001,
      real: 180_001,
    });
  });

  it('la mano de obra (línea LABOR) no se cuenta como repuesto: solo la parte del taller', () => {
    const onlyLabor = savedSaleProfit({ lines: [sale.lines[3]!], laborTotal: 80_001, mechanicTotal: 40_000, commission: 0 });
    expect(onlyLabor.real).toBe(40_001);
  });

  it('el cierre de mes suma ventas con la misma fórmula', () => {
    const one = savedSaleProfit(sale);
    expect(totalProfit([one, one])).toEqual(saleProfit({ productsProfit: 224_000, usedParts: 80_000, laborShop: 80_002, commission: 24_000 }));
    expect(totalProfit([]).real).toBe(0);
  });
});
