import { roundPrice } from './rounding';
import { PricingError, type PriceBreakdown, type RoundingRule } from './types';

export interface CalculateInput {
  /** Gross cost in pesos (the supplier's list price). */
  costGross: number | null;
  discountPct: number;
  ivaPct: number;
  marginPct: number;
  roundingRule: RoundingRule;
}

const ratio = (part: number, base: number): number | null => (base > 0 ? part / base : null);

/**
 * THE pricing rule:
 *   net        = gross x (1 - supplier discount)
 *   with VAT   = net x (1 + VAT)
 *   sale price = with VAT x (1 + margin), rounded
 * Intermediate values stay unrounded (like the Excel); only the stored results are rounded to pesos.
 */
export function calculatePrice(input: CalculateInput): PriceBreakdown {
  const { costGross, discountPct, ivaPct, marginPct, roundingRule } = input;
  if (costGross === null) throw new PricingError('Falta el precio bruto para calcular el precio de venta');
  if (!Number.isFinite(costGross) || costGross < 0) throw new PricingError('El precio bruto no puede ser negativo');
  if (!Number.isFinite(discountPct) || discountPct < 0 || discountPct > 1) throw new PricingError('El descuento debe estar entre 0 % y 100 %');
  if (!Number.isFinite(ivaPct) || ivaPct < 0 || ivaPct > 1) throw new PricingError('El IVA debe estar entre 0 % y 100 %');
  if (!Number.isFinite(marginPct) || marginPct < 0) throw new PricingError('La utilidad no puede ser negativa');

  const costNetRaw = costGross * (1 - discountPct);
  const costWithIvaRaw = costNetRaw * (1 + ivaPct);
  const priceRaw = costWithIvaRaw * (1 + marginPct);
  const salePrice = roundPrice(priceRaw, roundingRule);
  const profit = salePrice - costWithIvaRaw;

  return {
    costNet: Math.round(costNetRaw),
    costWithIva: Math.round(costWithIvaRaw),
    salePrice,
    priceBeforeRounding: Math.round(priceRaw),
    profitAmount: Math.round(profit),
    profitPct: ratio(profit, costWithIvaRaw),
    profitPctOnSale: ratio(profit, salePrice),
  };
}
