import { PROFIT_LINE_TYPES, profitOf, type DayProfit, type ProfitLine, type ProfitLineType, type SaleProfit } from '@maxi/shared';

/** El total de cada tipo de ganancia (de la fórmula única, no sumado en la pantalla). */
export function kindTotal(totals: SaleProfit, type: ProfitLineType): number {
  if (type === 'PRODUCT') return totals.productsProfit;
  if (type === 'USED_PART') return totals.usedParts;
  if (type === 'OUTSIDE_PART') return totals.outsideParts;
  return totals.laborShop;
}

/** El tipo que se muestra primero: el primero que tuvo ventas (el inventario si no hubo ninguna). */
export const firstProfitType = (profit: DayProfit): ProfitLineType => PROFIT_LINE_TYPES.find((type) => profit.lines[type].length > 0) ?? 'PRODUCT';

/** La fila final de una tabla: unidades, lo cobrado, lo descontado (un costo que falta cuenta 0) y la ganancia. */
export function lineTotals(lines: readonly ProfitLine[]): { quantity: number; sold: number; cost: number; profit: number } {
  return lines.reduce((t, l) => ({ quantity: t.quantity + l.quantity, sold: t.sold + l.sold, cost: t.cost + (l.cost ?? 0), profit: t.profit + l.profit }), {
    quantity: 0,
    sold: 0,
    cost: 0,
    profit: 0,
  });
}

/** Cuántos hay de un tipo para la tarjeta: trabajos de mano de obra (líneas) o unidades de repuestos. */
export const kindCount = (type: ProfitLineType, lines: readonly ProfitLine[]): number => (type === 'LABOR' ? lines.length : lineTotals(lines).quantity);

/** El precio del sistema (por unidad) si el repuesto se vendió a otro precio; null si no cambió o no aplica. */
export function changedListPrice(line: ProfitLine): number | null {
  if (line.listPrice === null || line.quantity <= 0) return null;
  return line.sold === line.listPrice * line.quantity ? null : line.listPrice;
}

/** La utilidad sobre el costo, como al vender (0.26 = 26 %); null sin costo (repuestos de segunda o sin costo guardado). */
export const markupOf = (line: ProfitLine): number | null => (line.cost ? profitOf(line.sold, line.cost).pct : null);
