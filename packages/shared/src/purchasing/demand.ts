/**
 * DEMANDA RECIENTE en «Por pedir» (decisión del usuario 2026-12-01): dentro de cada proveedor se separa lo que se acabó por
 * VENTAS RECIENTES (va marcado para el pedido) de lo agotado DE ANTES, la mercancía quieta de la carga inicial (va sin marcar).
 * Cuenta como consumo una venta o una salida manual de los últimos RECENT_DEMAND_DAYS días; una venta anulada no cuenta.
 */
export const RECENT_DEMAND_DAYS = 60;

/** Desde cuándo una venta o salida cuenta como reciente. */
export const recentDemandSince = (now: Date): Date => new Date(now.getTime() - RECENT_DEMAND_DAYS * 86_400_000);

/** Una salida del kardex (tipo OUT): una venta (`referenceType` SALE) o una salida manual. */
export interface Consumption {
  productId: string;
  createdAt: Date;
  referenceType: string | null;
  referenceId: string | null;
}

/** La última salida de cada producto, sin contar las ventas que luego se anularon (esa mercancía volvió). */
export function lastConsumption(movements: readonly Consumption[], voidedSaleIds: ReadonlySet<string>): Map<string, Date> {
  const last = new Map<string, Date>();
  for (const m of movements) {
    if (m.referenceType === 'SALE' && m.referenceId !== null && voidedSaleIds.has(m.referenceId)) continue;
    const current = last.get(m.productId);
    if (!current || m.createdAt > current) last.set(m.productId, m.createdAt);
  }
  return last;
}
