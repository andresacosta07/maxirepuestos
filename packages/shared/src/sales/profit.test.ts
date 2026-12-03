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
      outsideParts: 0,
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
    expect(totalProfit([one, one])).toEqual(saleProfit({ productsProfit: 224_000, usedParts: 80_000, outsideParts: 0, laborShop: 80_002, commission: 24_000 }));
    expect(totalProfit([]).real).toBe(0);
  });

  it('el repuesto comprado por fuera gana venta − compra (100 % del taller), por unidad; sin ganancia da 0', () => {
    // El ejemplo del dueño: brazo axial comprado en 30.000 y vendido en 35.000; empaques comprados y vendidos en 94.000.
    const outside = savedSaleProfit({
      lines: [
        { type: 'OUTSIDE_PART', quantity: 1, unitPrice: 35_000, lineTotal: 35_000, unitCost: 30_000 },
        { type: 'OUTSIDE_PART', quantity: 1, unitPrice: 94_000, lineTotal: 94_000, unitCost: 94_000 },
      ],
      laborTotal: 0,
      mechanicTotal: 0,
      commission: 0,
    });
    expect(outside.outsideParts).toBe(5_000);
    expect(outside.real).toBe(5_000);

    const several = savedSaleProfit({
      lines: [{ type: 'OUTSIDE_PART', quantity: 2, unitPrice: 175_000, lineTotal: 350_000, unitCost: 150_000 }],
      laborTotal: 0,
      mechanicTotal: 0,
      commission: 0,
    });
    expect(several.outsideParts).toBe(50_000);
  });

  it('vender un repuesto por fuera con pérdida resta de la utilidad', () => {
    const loss = savedSaleProfit({
      lines: [{ type: 'OUTSIDE_PART', quantity: 1, unitPrice: 90_000, lineTotal: 90_000, unitCost: 100_000 }],
      laborTotal: 0,
      mechanicTotal: 0,
      commission: 0,
    });
    expect(loss.real).toBe(-10_000);
  });
});
