export const STOCK_STATUSES = ['SOLD_OUT', 'LOW', 'SHORT', 'OK'] as const;
export type StockStatus = (typeof STOCK_STATUSES)[number];

export const STOCK_STATUS_LABELS: Record<StockStatus, string> = {
  SOLD_OUT: 'Agotado',
  LOW: 'Stock bajo',
  SHORT: 'Faltan para el objetivo',
  OK: 'Disponible',
};

/**
 * Stock health of a product:
 *  - SOLD_OUT: nothing left.
 *  - LOW: below the minimum (restock alert); having exactly the minimum is NOT low.
 *  - SHORT: at or above the minimum but still below the target stock.
 *  - OK: the target is met.
 */
export function stockStatus(stock: number, min: number, target: number): StockStatus {
  if (stock <= 0) return 'SOLD_OUT';
  if (stock < min) return 'LOW';
  if (stock < target) return 'SHORT';
  return 'OK';
}

/** Units missing to reach the target (0 when met). */
export const shortfall = (stock: number, target: number): number => Math.max(target - stock, 0);

/** Products in these states raise a restock alert. */
export const needsRestock = (status: StockStatus): boolean => status === 'SOLD_OUT' || status === 'LOW';

/**
 * How many units to order: what is missing to reach the target, minus what is already on order.
 * Never suggests 0 for a product that has no pending order (at least 1).
 */
export function suggestedOrderQuantity(stock: number, target: number, onOrder: number): number {
  const missing = Math.max(target - stock - onOrder, 0);
  return missing === 0 && onOrder === 0 ? 1 : missing;
}
