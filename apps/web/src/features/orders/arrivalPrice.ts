import { PricingError, arrivalEffect, calculatePrice, formatCop, resolvePricing, type ArrivalEffect } from '@maxi/shared';
import type { RulesResponse } from '../../lib/types';

/** Lo que hace falta de un producto para anticipar su precio al recibir mercancía. */
export interface ArrivalItem {
  supplierId: string | null;
  categoryId: string;
  ownMarginPct: number | null;
  /** El precio bruto que hoy fija el precio de venta. */
  currentCostGross: number | null;
  salePrice: number;
  stockOnHand: number;
}

export interface ArrivalPreview {
  effect: ArrivalEffect;
  /** Costo con IVA por unidad de lo que llega (con el descuento del proveedor). */
  costWithIva: number;
  /** Precio de venta que da ese precio bruto. */
  newPrice: number;
  /** Descuento del proveedor del producto e IVA general (fracciones), para mostrar el desglose como en la factura. */
  discountPct: number;
  ivaPct: number;
}

/**
 * Con la regla única de precios (descuento del proveedor, IVA y utilidad), qué costo y qué precio de venta da el precio bruto de
 * la factura, y qué le pasará al precio del producto (lotes, 2026-12-11). null = todavía no se puede calcular.
 */
export function arrivalPreview(rules: RulesResponse | undefined, item: ArrivalItem, costGross: number): ArrivalPreview | null {
  if (!rules?.general || !Number.isInteger(costGross) || costGross <= 0) return null;
  const resolved = resolvePricing({
    ownMarginPct: item.ownMarginPct,
    categoryMarginPct: rules.categories.find((c) => c.categoryId === item.categoryId)?.marginPct,
    supplierDiscountPct: item.supplierId ? rules.suppliers.find((s) => s.supplierId === item.supplierId)?.discountPct : undefined,
    general: rules.general,
  });
  try {
    const price = calculatePrice({ costGross, ...resolved });
    return {
      effect: arrivalEffect({ currentCostGross: item.currentCostGross, newCostGross: costGross, stockOnHand: item.stockOnHand }),
      costWithIva: price.costWithIva,
      newPrice: price.salePrice,
      discountPct: resolved.discountPct,
      ivaPct: resolved.ivaPct,
    };
  } catch (error) {
    if (error instanceof PricingError) return null;
    throw error;
  }
}

/** El aviso, en palabras, de lo que pasará con el precio de venta. */
export function arrivalMessage(preview: ArrivalPreview, item: ArrivalItem): string {
  // El costo cambió poco y, por el redondeo, el precio de venta queda igual: decir «pasa de X a X» confunde.
  const samePrice = preview.newPrice === item.salePrice && item.currentCostGross !== null;
  switch (preview.effect) {
    case 'same':
      return 'Mismo precio: no cambia nada.';
    case 'up':
      if (item.currentCostGross === null) return `Toma este costo: se venderá a ${formatCop(preview.newPrice)}.`;
      if (samePrice) return `Subió el costo, pero con el redondeo el precio de venta sigue en ${formatCop(preview.newPrice)}.`;
      return item.stockOnHand > 0
        ? `Subió: todo el stock pasa de ${formatCop(item.salePrice)} a ${formatCop(preview.newPrice)}.`
        : `Subió: el precio pasa de ${formatCop(item.salePrice)} a ${formatCop(preview.newPrice)}.`;
    case 'down-now':
      return `Bajó y no había stock: el precio pasa a ${formatCop(preview.newPrice)}.`;
    case 'down-later':
      if (samePrice) return `Bajó el costo, pero con el redondeo el precio de venta sigue en ${formatCop(preview.newPrice)}.`;
      return `Bajó: se sigue vendiendo a ${formatCop(item.salePrice)} hasta que se ${item.stockOnHand === 1 ? 'venda la unidad' : `vendan las ${item.stockOnHand} unidades`} que hay; luego pasa a ${formatCop(preview.newPrice)}.`;
  }
}
