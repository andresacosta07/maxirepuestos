import {
  addDays,
  closingEntries,
  closingOutByAccount,
  discrepancyOf,
  expectedBalance,
  insufficientFunds,
  type AccountFlow,
  type TransferRow,
} from '@maxi/shared';
import type { DayAccount, DayView } from './cashQueries';

/** Los movimientos que se escriben a mano en el cierre del día. */
export type EntryKind = 'EXPENSE' | 'FEE' | 'WITHDRAWAL' | 'DISCREPANCY' | 'TRANSFER';

export interface CloseChoices {
  lunchSeller: boolean;
  lunchMechanic: boolean;
  /** Por cada venta anulada del día: de qué cuenta sale la devolución. */
  refundAccounts: Record<string, string>;
}

/**
 * Lo que sale de cada cuenta con los movimientos que hará el cierre (antes de que existan): el pago al mecánico y el almuerzo del
 * efectivo y cada devolución de su cuenta (por defecto el efectivo). Usa closingEntries de packages/shared, la misma lista que
 * guarda la API al cerrar.
 */
export function autoOutByAccount(day: DayView, choices: CloseChoices): Map<string, number> {
  const cashId = day.accounts.find((a) => a.kind === 'CASH' && a.isActive)?.id ?? '';
  const entries = closingEntries({
    day: day.day,
    cashAccountId: cashId,
    lunchAmount: day.lunchAmount,
    lunchSeller: choices.lunchSeller,
    lunchMechanic: choices.lunchMechanic,
    mechanics: day.mechanics,
    refunds: day.refunds.map((refund) => ({ ...refund, accountId: choices.refundAccounts[refund.saleId] ?? cashId })),
  });
  // Sin cuenta de efectivo activa la API no deja cerrar: lo que saldría del efectivo no se muestra en ninguna cuenta.
  return closingOutByAccount(entries.filter((entry) => entry.accountId !== ''));
}

/** Lo que los libros esperan en la cuenta al final del día. Un día cerrado muestra la cifra guardada. */
export function expectedFor(account: DayAccount, autoOut: Map<string, number>): number {
  if (account.snapshot) return account.snapshot.expected;
  const flow: AccountFlow = {
    openingBalance: account.openingBalance,
    salesIn: account.salesIn,
    otherIn: account.manualIn,
    out: account.manualOut + (autoOut.get(account.id) ?? 0),
  };
  return expectedBalance(flow);
}

/** Lo que tiene la cuenta en este momento del día según los libros (sin lo que hará el cierre). */
export const dayBalance = (account: DayAccount): number => expectedFor(account, new Map());

/**
 * SIN SALDO NO SALE PLATA (2026-12-01): el aviso del formulario antes de guardar, o null. La cuenta de la que sale: el efectivo
 * en un gasto, la elegida en una comisión, un retiro, un traslado o un ajuste que RESTA (uno que suma no saca plata). La API
 * revisa además que hoy no quede en negativo.
 */
export function entryFundsProblem(
  kind: EntryKind,
  accounts: readonly DayAccount[],
  form: { accountId: string; amount: number; subtracts: boolean },
): string | null {
  if (form.amount <= 0 || (kind === 'DISCREPANCY' && !form.subtracts)) return null;
  const source = kind === 'EXPENSE' ? accounts.find((a) => a.kind === 'CASH' && a.isActive) : accounts.find((a) => a.id === form.accountId);
  return source ? insufficientFunds(source.name, dayBalance(source), form.amount) : null;
}

/** Lo que la persona contó (o lo esperado mientras no ha escrito nada) y la diferencia. */
export function countRow(expected: number, typed: string | undefined): { counted: number; difference: number } {
  const counted = typed === undefined || typed === '' ? expected : Number(typed);
  return { counted, difference: discrepancyOf(expected, counted) };
}

/** El período inicial del registro de traslados: el mes actual (sin ir antes del inicio de los libros) hasta hoy. */
export function defaultTransfersRange(today: string, openingDate: string): { from: string; to: string } {
  const monthStart = `${today.slice(0, 7)}-01`;
  return { from: monthStart < openingDate ? openingDate : monthStart, to: today };
}

/** Los traslados agrupados por día, en el orden en que llegan (del más reciente al más antiguo). */
export function groupTransfersByDay(items: readonly TransferRow[]): Array<{ day: string; items: TransferRow[] }> {
  const groups: Array<{ day: string; items: TransferRow[] }> = [];
  for (const item of items) {
    const last = groups.at(-1);
    if (last?.day === item.day) last.items.push(item);
    else groups.push({ day: item.day, items: [item] });
  }
  return groups;
}

/** Los días que puede mostrar la pantalla: del primer día de los libros a hoy. */
export const dayBounds = (openingDate: string, today: string) => ({ min: openingDate, max: today });
export const previousDay = (day: string, min: string): string => (day > min ? addDays(day, -1) : day);
export const followingDay = (day: string, max: string): string => (day < max ? addDays(day, 1) : day);

const dayFormat = new Intl.DateTimeFormat('es-CO', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
/** "2026-11-24" -> "martes, 24 de noviembre de 2026" (el día es una fecha de calendario, no un instante). */
export const formatDay = (day: string): string => dayFormat.format(new Date(`${day}T12:00:00.000Z`));

export interface CountRow {
  account: DayAccount;
  openingBalance: number;
  salesIn: number;
  entriesIn: number;
  out: number;
  expected: number;
  counted: number;
  difference: number;
}

/** Una fila del cuadre por cuenta: día abierto = lo que esperan los libros ahora (y lo escrito); día cerrado = la foto guardada. */
export function buildCountRows(day: DayView, autoOut: Map<string, number>, typed: Record<string, string>): CountRow[] {
  return day.accounts.map((account) => {
    const saved = account.snapshot;
    const expected = expectedFor(account, autoOut);
    const { counted, difference } = saved ? { counted: saved.counted, difference: saved.difference } : countRow(expected, typed[account.id]);
    return {
      account,
      openingBalance: account.openingBalance,
      salesIn: account.salesIn,
      entriesIn: saved ? saved.otherIn : account.manualIn,
      out: saved ? saved.out : account.manualOut + (autoOut.get(account.id) ?? 0),
      expected,
      counted,
      difference,
    };
  });
}
