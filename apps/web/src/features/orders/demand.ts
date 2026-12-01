import { bogotaDay, daysBetween } from '@maxi/shared';

/**
 * Separa las filas de un proveedor en «Por ventas recientes» (van marcadas) y «Agotados de antes» (mercancía quieta, sin marcar).
 * Un producto está en uno solo de los dos (decisión del usuario 2026-12-01).
 */
export function splitByDemand<T extends { item: { recentDemand: boolean } }>(rows: readonly T[]): { recent: T[]; earlier: T[] } {
  return { recent: rows.filter((r) => r.item.recentDemand), earlier: rows.filter((r) => !r.item.recentDemand) };
}

/** Hace cuánto fue la última venta o salida: «Salió hoy», «Salió ayer» o «Salió hace 12 días» (días de Bogotá). */
export function lastExitLabel(iso: string, now: Date = new Date()): string {
  const days = daysBetween(bogotaDay(iso), bogotaDay(now)).length - 1;
  if (days <= 0) return 'Salió hoy';
  if (days === 1) return 'Salió ayer';
  return `Salió hace ${days} días`;
}
