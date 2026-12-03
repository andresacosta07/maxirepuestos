/**
 * La utilidad de una venta, en UN solo lugar (M-11 de AUDITORIA.md). La usan la utilidad real de cada venta (API), el cierre
 * de mes (API) y la utilidad estimada que ve el vendedor al armar la venta (web): antes cada uno tenía su propia copia.
 *
 * Utilidad = lo que ganaron los repuestos sobre su costo + repuestos de segunda (100 % del taller) + repuestos comprados por
 * fuera (venta − compra, 100 % del taller) + la mitad de la mano de obra que es del taller − la comisión del marketplace.
 */
export interface SaleProfit {
  /** Lo que ganaron los repuestos del inventario sobre su costo. */
  productsProfit: number;
  /** Repuestos de segunda: todo es del taller. */
  usedParts: number;
  /** Repuestos comprados por fuera: lo vendido menos lo que costó la compra; todo es del taller. */
  outsideParts: number;
  /** La parte de la mano de obra que queda en el taller (la otra mitad es del mecánico). */
  laborShop: number;
  /** Lo que se quedó el marketplace. */
  commission: number;
  /** Antes de la comisión. */
  gross: number;
  /** La utilidad real: gross − commission. */
  real: number;
}

type ProfitParts = Pick<SaleProfit, 'productsProfit' | 'usedParts' | 'outsideParts' | 'laborShop' | 'commission'>;

/** Suma las partes de la utilidad (la fórmula única). */
export function saleProfit(parts: ProfitParts): SaleProfit {
  const gross = parts.productsProfit + parts.usedParts + parts.outsideParts + parts.laborShop;
  return { ...parts, gross, real: gross - parts.commission };
}

/** Una línea guardada de una venta, con el costo que tenía el repuesto CUANDO se vendió. */
export interface SavedSaleLine {
  type: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  /** null = el producto no tenía costo registrado (cuenta como costo 0). En un repuesto por fuera es lo que costó la compra. */
  unitCost: number | null;
}

/** La utilidad de una venta ya guardada (con el costo de cada línea). */
export function savedSaleProfit(sale: { lines: readonly SavedSaleLine[]; laborTotal: number; mechanicTotal: number; commission: number }): SaleProfit {
  let productsProfit = 0;
  let usedParts = 0;
  let outsideParts = 0;
  for (const line of sale.lines) {
    if (line.type === 'PRODUCT') productsProfit += (line.unitPrice - (line.unitCost ?? 0)) * line.quantity;
    else if (line.type === 'USED_PART') usedParts += line.lineTotal;
    else if (line.type === 'OUTSIDE_PART') outsideParts += (line.unitPrice - (line.unitCost ?? 0)) * line.quantity;
  }
  return saleProfit({ productsProfit, usedParts, outsideParts, laborShop: sale.laborTotal - sale.mechanicTotal, commission: sale.commission });
}

/** Suma la utilidad de varias ventas (el cierre de mes). */
export function totalProfit(profits: readonly SaleProfit[]): SaleProfit {
  const sum = (key: keyof ProfitParts) => profits.reduce((total, p) => total + p[key], 0);
  return saleProfit({
    productsProfit: sum('productsProfit'),
    usedParts: sum('usedParts'),
    outsideParts: sum('outsideParts'),
    laborShop: sum('laborShop'),
    commission: sum('commission'),
  });
}
