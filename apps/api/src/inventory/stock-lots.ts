import { ConflictException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { LotError, fifoTake, lotsInFifoOrder, type LotSource, type LotTake } from '@maxi/shared';

type Tx = Prisma.TransactionClient;

/** Los costos que se congelan en un lote al entrar (lo que realmente costó cada unidad). */
export interface LotCost {
  costGross: number | null;
  costNet: number | null;
  costWithIva: number | null;
}

/** De dónde sale un lote nuevo (OPENING solo lo creó la migración). */
export type NewLotSource = Exclude<LotSource, 'OPENING'>;

const LOT_SELECT = { id: true, createdAt: true, quantityLeft: true, costGross: true, costNet: true, costWithIva: true } satisfies Prisma.StockLotSelect;
export type LotRow = Prisma.StockLotGetPayload<{ select: typeof LOT_SELECT }>;

/** Los lotes del producto que aún tienen unidades, del más antiguo al más nuevo. */
export async function openLots(tx: Tx, productId: string): Promise<LotRow[]> {
  return lotsInFifoOrder(await tx.stockLot.findMany({ where: { productId, quantityLeft: { gt: 0 } }, select: LOT_SELECT }));
}

/** Qué unidades sacaría una salida (PEPS), sin escribir nada: así el movimiento del kardex nace ya con su costo. */
export async function planTake(tx: Tx, productId: string, quantity: number): Promise<LotTake[]> {
  try {
    return fifoTake(await openLots(tx, productId), quantity);
  } catch (error) {
    // Lotes ≠ stock: no debería pasar (todo movimiento pasa por aquí); «Revisar la información» lo detecta.
    if (error instanceof LotError) throw new ConflictException('El stock del producto no cuadra con sus lotes. Usa «Revisar la información» en Configuración.');
    throw error;
  }
}

/** Saca de cada lote lo planeado (con bloqueo optimista por lote) y deja el rastro en StockLotMove. */
export async function applyTake(tx: Tx, takes: readonly LotTake[], movementId: string): Promise<void> {
  for (const take of takes) {
    const updated = await tx.stockLot.updateMany({
      where: { id: take.lotId, quantityLeft: { gte: take.quantity } },
      data: { quantityLeft: { decrement: take.quantity } },
    });
    if (updated.count !== 1) throw new ConflictException('El stock cambió mientras se registraba el movimiento. Intenta de nuevo.');
    await tx.stockLotMove.create({ data: { lotId: take.lotId, movementId, quantity: -take.quantity } });
  }
}

/** Una entrada de mercancía: un lote nuevo con su costo. */
export async function addLot(tx: Tx, args: { productId: string; movementId: string; source: NewLotSource; quantity: number; cost: LotCost }): Promise<void> {
  const lot = await tx.stockLot.create({
    data: { productId: args.productId, movementId: args.movementId, source: args.source, quantityIn: args.quantity, quantityLeft: args.quantity, ...args.cost },
    select: { id: true },
  });
  await tx.stockLotMove.create({ data: { lotId: lot.id, movementId: args.movementId, quantity: args.quantity } });
}

/**
 * Anular una venta: lo que salió de cada lote vuelve a ESE lote (con su costo original y su lugar en la fila). Lo que no tenga
 * rastro (ventas hechas antes de que existieran los lotes) entra como un lote nuevo con `fallbackCost`.
 * Devuelve cómo quedó repartido para que el movimiento del kardex nazca con su costo.
 */
export async function planReturn(tx: Tx, args: { productId: string; saleId: string; quantity: number }): Promise<{ back: LotTake[]; missing: number }> {
  const moves = await tx.stockLotMove.findMany({
    where: { movement: { productId: args.productId, referenceId: args.saleId, referenceType: { in: ['SALE', 'SALE_VOID'] } } },
    select: { quantity: true, lot: { select: LOT_SELECT } },
  });
  // Por lote: lo que la venta sacó y todavía no ha vuelto (de una anulación anterior de otra línea del mismo producto).
  const outstanding = new Map<string, { lot: LotRow; quantity: number }>();
  for (const move of moves) {
    const entry = outstanding.get(move.lot.id) ?? { lot: move.lot, quantity: 0 };
    entry.quantity -= move.quantity;
    outstanding.set(move.lot.id, entry);
  }
  const back: LotTake[] = [];
  let missing = args.quantity;
  for (const lot of lotsInFifoOrder([...outstanding.values()].map((e) => ({ ...e.lot, pending: e.quantity })))) {
    if (missing <= 0) break;
    if (lot.pending <= 0) continue;
    const quantity = Math.min(lot.pending, missing);
    back.push({ lotId: lot.id, quantity, costWithIva: lot.costWithIva });
    missing -= quantity;
  }
  return { back, missing };
}

export async function applyReturn(tx: Tx, back: readonly LotTake[], movementId: string): Promise<void> {
  for (const item of back) {
    await tx.stockLot.update({ where: { id: item.lotId }, data: { quantityLeft: { increment: item.quantity } } });
    await tx.stockLotMove.create({ data: { lotId: item.lotId, movementId, quantity: item.quantity } });
  }
}

/**
 * El administrador corrigió el precio bruto del producto (edición o importación): es el costo de lo que hay en stock, así que los
 * lotes con unidades toman los costos nuevos. Los lotes ya vacíos no cambian (su historia queda como fue).
 */
export async function revalueOpenLots(tx: Tx, productId: string, cost: LotCost): Promise<void> {
  await tx.stockLot.updateMany({ where: { productId, quantityLeft: { gt: 0 } }, data: cost });
}
