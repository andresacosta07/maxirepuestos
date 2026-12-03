import { MECHANIC_SHARE, type SaleLineType, type SaleStatus } from './constants';

/** What the money calculations need of a line (labor always counts as one unit). */
export interface PricedLine {
  type: SaleLineType;
  quantity?: number;
  unitPrice: number;
}

export const lineTotal = (line: PricedLine): number => (line.type === 'LABOR' ? 1 : (line.quantity ?? 1)) * line.unitPrice;

/** The mechanic's half of a labor amount; the shop keeps the rest (an odd peso stays with the shop). */
export function splitLabor(amount: number): { mechanic: number; shop: number } {
  const mechanic = Math.floor(amount * MECHANIC_SHARE);
  return { mechanic, shop: amount - mechanic };
}

export interface SaleTotals {
  total: number;
  /** Inventory parts + used parts: 100 % for the shop. */
  partsTotal: number;
  laborTotal: number;
  /** Paid to the mechanic in full (even when the customer has not paid yet). */
  mechanicTotal: number;
  shopLaborTotal: number;
}

export function saleTotals(lines: readonly PricedLine[]): SaleTotals {
  let partsTotal = 0;
  let laborTotal = 0;
  let mechanicTotal = 0;
  for (const line of lines) {
    const amount = lineTotal(line);
    if (line.type === 'LABOR') {
      laborTotal += amount;
      mechanicTotal += splitLabor(amount).mechanic;
    } else {
      partsTotal += amount;
    }
  }
  return { total: partsTotal + laborTotal, partsTotal, laborTotal, mechanicTotal, shopLaborTotal: laborTotal - mechanicTotal };
}

export const saleStatusFor = (total: number, paid: number): Exclude<SaleStatus, 'VOID'> => (paid >= total ? 'PAID' : 'OPEN');

/** Profit of selling at `price` a part that costs `cost` (VAT included). pct is over the cost, like the inventory. */
export function profitOf(price: number, cost: number): { amount: number; pct: number | null } {
  const amount = price - cost;
  return { amount, pct: cost > 0 ? amount / cost : null };
}

/** Cómo se llegó al costo de un repuesto, para que el ADMINISTRADOR lo vea al vender (el vendedor nunca lo recibe). */
export interface CostBreakdown {
  /** Precio bruto del proveedor. */
  gross: number;
  /** Lo que se descontó del bruto (descuento del proveedor) y su porcentaje como fracción (0.1 = 10 %). */
  discountAmount: number;
  discountPct: number;
  /** Valor neto: bruto menos el descuento. */
  net: number;
  /** El IVA sumado al neto y su porcentaje como fracción. */
  ivaAmount: number;
  ivaPct: number;
  /** Costo con IVA: lo que realmente cuesta el repuesto. */
  withIva: number;
}

/** El desglose del costo con los valores GUARDADOS del producto; null si falta alguno (producto sin costo). */
export function costBreakdownOf(product: { costGross: number | null; costNet: number | null; costWithIva: number | null }): CostBreakdown | null {
  const { costGross: gross, costNet: net, costWithIva: withIva } = product;
  if (gross === null || net === null || withIva === null || gross <= 0 || net <= 0) return null;
  return {
    gross,
    discountAmount: gross - net,
    discountPct: (gross - net) / gross,
    net,
    ivaAmount: withIva - net,
    ivaPct: (withIva - net) / net,
    withIva,
  };
}
