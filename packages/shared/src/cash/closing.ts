import { lunchCount } from './calc';

/**
 * Los movimientos que hace el cierre del día, en UN solo lugar (M-12 de AUDITORIA.md): la API los guarda al cerrar y la pantalla
 * los usa para mostrar el «esperado» ANTES de cerrar. Así la vista previa nunca se separa de lo que el servidor guarda.
 *
 * - Pago al mecánico: su 50 % de la mano de obra del día, del EFECTIVO.
 * - Almuerzo: el del vendedor y, solo los sábados, el del mecánico, del EFECTIVO.
 * - Devoluciones: por cada venta anulada ese día, de la cuenta elegida.
 */
export interface ClosingInput {
  day: string;
  /** La cuenta de efectivo activa (de ahí salen el pago al mecánico y los almuerzos). */
  cashAccountId: string;
  lunchAmount: number;
  lunchSeller: boolean;
  /** Se ignora si el día no es sábado. */
  lunchMechanic: boolean;
  mechanics: readonly { mechanicId: string; name: string; amount: number; salesCount: number }[];
  /** Cada devolución con la cuenta de la que sale. */
  refunds: readonly { saleId: string; code: string; amount: number; accountId: string }[];
}

export type ClosingEntryType = 'MECHANIC_PAY' | 'LUNCH' | 'REFUND';

/** Un movimiento del cierre. `amount` es negativo: es plata que sale de la cuenta. */
export interface ClosingEntry {
  type: ClosingEntryType;
  accountId: string;
  amount: number;
  mechanicId?: string;
  saleId?: string;
  note: string;
}

const salesWord = (count: number): string => (count === 1 ? 'venta' : 'ventas');

/** Los movimientos que hará el cierre del día (pago al mecánico, almuerzos y devoluciones), en ese orden. */
export function closingEntries(input: ClosingInput): ClosingEntry[] {
  const entries: ClosingEntry[] = input.mechanics.map((m): ClosingEntry => ({
    type: 'MECHANIC_PAY',
    accountId: input.cashAccountId,
    amount: -m.amount,
    mechanicId: m.mechanicId,
    note: `Pago a ${m.name} (${m.salesCount} ${salesWord(m.salesCount)} con mano de obra)`,
  }));
  if (input.lunchAmount > 0) {
    const lunch = (note: string): ClosingEntry => ({ type: 'LUNCH', accountId: input.cashAccountId, amount: -input.lunchAmount, note });
    if (input.lunchSeller) entries.push(lunch('Almuerzo del vendedor'));
    if (lunchCount(input.day, { seller: false, mechanic: input.lunchMechanic }) > 0) entries.push(lunch('Almuerzo del mecánico (sábado)'));
  }
  for (const refund of input.refunds) {
    entries.push({
      type: 'REFUND',
      accountId: refund.accountId,
      amount: -refund.amount,
      saleId: refund.saleId,
      note: `Devolución al cliente de ${refund.code}`,
    });
  }
  return entries;
}

/** Lo que sale de cada cuenta con esos movimientos (en positivo). */
export function closingOutByAccount(entries: readonly ClosingEntry[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const entry of entries) out.set(entry.accountId, (out.get(entry.accountId) ?? 0) - entry.amount);
  return out;
}
