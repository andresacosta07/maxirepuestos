/**
 * REGISTRO DE TRASLADOS (decisión del usuario 2026-12-01). Un traslado se guarda como DOS movimientos con el mismo `groupId`: el
 * que sale (negativo) y el que entra (positivo). Para la persona es UNA sola cosa: «Efectivo → Nequi Andres $ 50.000». Aquí se
 * unen las dos patas (en «Movimientos del día» y en la pestaña «Traslados») y se valida el período del registro.
 */
import { z } from 'zod';
import { daysBetween } from './calc';

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida (AAAA-MM-DD)');

/** Período del registro de traslados (días de Bogotá); hasta un año. */
export const cashTransfersQuerySchema = z
  .object({ from: day, to: day })
  .strict()
  .refine((q) => q.from <= q.to, { path: ['from'], message: 'La fecha «desde» no puede ser posterior a «hasta»' })
  .refine((q) => daysBetween(q.from, q.to).length <= 366, { path: ['to'], message: 'El rango puede ser de hasta un año' });
export type CashTransfersQuery = z.infer<typeof cashTransfersQuerySchema>;

/** Un traslado del registro (incluye los anulados, marcados). */
export interface TransferRow {
  groupId: string;
  day: string;
  from: { id: string; name: string };
  to: { id: string; name: string };
  amount: number;
  /** null cuando es la nota automática «Traslado de X a Y» (ya se ve en el origen → destino). */
  note: string | null;
  createdBy: string;
  createdAt: string;
  voided: { at: string; by: string | null; reason: string | null } | null;
}

export interface TransferList {
  from: string;
  to: string;
  items: TransferRow[];
  /** Solo los NO anulados. */
  total: { count: number; amount: number };
}

interface Leg {
  type: string;
  groupId: string | null;
  amount: number;
}

/** Una fila: un movimiento suelto o un traslado con sus dos patas (`from` = la que sale, `to` = la que entra). */
export type JoinedRow<T extends Leg> = { kind: 'entry'; entry: T } | { kind: 'transfer'; from: T; to: T };

/**
 * Une las dos patas de cada traslado en una fila, en el lugar de la primera; los demás movimientos quedan igual y en su orden.
 * Si a un traslado le falta una pata (no debería pasar), sus movimientos quedan sueltos.
 */
export function joinTransfers<T extends Leg>(entries: readonly T[]): Array<JoinedRow<T>> {
  const legs = new Map<string, T[]>();
  for (const e of entries) if (e.type === 'TRANSFER' && e.groupId) legs.set(e.groupId, [...(legs.get(e.groupId) ?? []), e]);
  const rows: Array<JoinedRow<T>> = [];
  const done = new Set<string>();
  for (const e of entries) {
    const pair = e.type === 'TRANSFER' && e.groupId ? legs.get(e.groupId) : undefined;
    const from = pair?.find((leg) => leg.amount < 0);
    const to = pair?.find((leg) => leg.amount > 0);
    if (!e.groupId || pair?.length !== 2 || !from || !to) {
      rows.push({ kind: 'entry', entry: e });
      continue;
    }
    if (done.has(e.groupId)) continue;
    done.add(e.groupId);
    rows.push({ kind: 'transfer', from, to });
  }
  return rows;
}

/** La nota que escribió la persona, o null si es la automática «Traslado de X a Y». */
export const transferNote = (note: string | null, from: string, to: string): string | null =>
  note === null || note === `Traslado de ${from} a ${to}` ? null : note;
