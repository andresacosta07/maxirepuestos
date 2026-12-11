/**
 * Lotes de mercancía (decisión del usuario 2026-12-11). Cada entrada guarda el costo REAL al que llegó; las salidas toman primero
 * del lote más antiguo (PEPS: primero en entrar, primero en salir) y la venta guarda el costo de lo que realmente salió.
 *
 * PRECIO DE VENTA: lo fija el lote MÁS CARO que aún tiene unidades. Así:
 * - si el proveedor SUBE el precio, todo el stock pasa al precio nuevo apenas llega (lo cobrado alcanza para reponer);
 * - si lo BAJA, se sigue vendiendo al precio anterior hasta que se acaben las unidades que costaron más, y luego baja solo;
 * - si el producto estaba agotado, el precio nuevo aplica de una vez.
 */

export interface LotView {
  id: string;
  createdAt: Date | string;
  quantityLeft: number;
  costGross: number | null;
  costWithIva: number | null;
}

export interface LotTake {
  lotId: string;
  quantity: number;
  /** Costo con IVA por unidad de ese lote (null = el lote no tiene costo registrado). */
  costWithIva: number | null;
}

export class LotError extends Error {}

export const LOT_SOURCES = ['OPENING', 'INITIAL', 'IN', 'ADJUST_IN'] as const;
export type LotSource = (typeof LOT_SOURCES)[number];

export const LOT_SOURCE_LABELS: Record<LotSource, string> = {
  OPENING: 'Stock que ya había',
  INITIAL: 'Inventario inicial',
  IN: 'Entrada de mercancía',
  ADJUST_IN: 'Ajuste de entrada',
};

/** Un lote en el detalle del producto (solo administrador: lleva costos). */
export interface ProductLot {
  id: string;
  source: LotSource;
  createdAt: string;
  costGross: number | null;
  costNet: number | null;
  costWithIva: number | null;
  quantityIn: number;
  quantityLeft: number;
  /** Es el lote que hoy fija el precio de venta (el más caro con unidades). */
  setsPrice: boolean;
  /** Es el siguiente en venderse (el más antiguo con unidades). */
  sellsNext: boolean;
}

const time = (value: Date | string): number => new Date(value).getTime();

/** Los lotes en el orden en que se venden: el más antiguo primero (a igual fecha, por id). */
export function lotsInFifoOrder<T extends LotView>(lots: readonly T[]): T[] {
  return [...lots].sort((a, b) => time(a.createdAt) - time(b.createdAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Toma `quantity` unidades de los lotes, del más antiguo al más nuevo. Falla si los lotes no alcanzan (no debería pasar: lotes = stock). */
export function fifoTake(lots: readonly LotView[], quantity: number): LotTake[] {
  const takes: LotTake[] = [];
  let missing = quantity;
  for (const lot of lotsInFifoOrder(lots)) {
    if (missing <= 0) break;
    if (lot.quantityLeft <= 0) continue;
    const take = Math.min(lot.quantityLeft, missing);
    takes.push({ lotId: lot.id, quantity: take, costWithIva: lot.costWithIva });
    missing -= take;
  }
  if (missing > 0) throw new LotError('Los lotes del producto no alcanzan para esta salida');
  return takes;
}

/**
 * El costo con IVA POR UNIDAD de lo que salió, redondeado al peso. Si salió de lotes con distinto costo es el promedio de esas
 * unidades (la diferencia por redondeo es de menos de un peso por unidad). null si alguna unidad salió de un lote sin costo.
 */
export function unitCostOf(takes: readonly LotTake[]): number | null {
  const quantity = takes.reduce((sum, t) => sum + t.quantity, 0);
  if (quantity === 0 || takes.some((t) => t.costWithIva === null)) return null;
  const total = takes.reduce((sum, t) => sum + t.quantity * (t.costWithIva as number), 0);
  return Math.round(total / quantity);
}

/**
 * Qué le pasa al precio de venta cuando llega mercancía con el precio bruto `newCostGross` (la misma regla de `pricingLot`, para
 * avisarlo ANTES de recibir). `currentCostGross` = el bruto que hoy fija el precio (el del lote más caro con unidades).
 * - same: no cambia nada;
 * - up: llegó más cara (o el producto no tenía costo): todo el stock pasa al precio nuevo ya;
 * - down-now: llegó más barata y no había stock: el precio baja ya;
 * - down-later: llegó más barata y hay stock: se sigue vendiendo al precio actual hasta que se acaben esas unidades.
 */
export type ArrivalEffect = 'same' | 'up' | 'down-now' | 'down-later';

export function arrivalEffect(args: { currentCostGross: number | null; newCostGross: number; stockOnHand: number }): ArrivalEffect {
  if (args.currentCostGross === null || args.newCostGross > args.currentCostGross) return 'up';
  if (args.newCostGross === args.currentCostGross) return 'same';
  return args.stockOnHand > 0 ? 'down-later' : 'down-now';
}

/**
 * El lote que fija el precio de venta: el de MAYOR costo con IVA entre los que aún tienen unidades (a igual costo, el más nuevo).
 * null = no queda ningún lote con costo (agotado o sin costo): el producto conserva el precio que tiene.
 */
export function pricingLot<T extends LotView>(lots: readonly T[]): T | null {
  let best: T | null = null;
  for (const lot of lotsInFifoOrder(lots)) {
    if (lot.quantityLeft <= 0 || lot.costWithIva === null || lot.costGross === null) continue;
    if (!best || (lot.costWithIva as number) >= (best.costWithIva as number)) best = lot;
  }
  return best;
}
