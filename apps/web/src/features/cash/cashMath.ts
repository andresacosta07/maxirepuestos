import {
  addDays,
  CASH_ENTRY_LABELS,
  closingEntries,
  closingOutByAccount,
  discrepancyOf,
  expectedBalance,
  type AccountFlow,
  type CashEntryType,
  type ClosingEntry,
} from '@maxi/shared';
import type { DayAccount, DayView } from './cashQueries';

export interface CloseChoices {
  lunchSeller: boolean;
  lunchMechanic: boolean;
  /** Por cada venta anulada del día: de qué cuenta sale la devolución. */
  refundAccounts: Record<string, string>;
}

/**
 * Los movimientos que hará el cierre (antes de que existan): el pago al mecánico y el almuerzo del efectivo y cada devolución de
 * su cuenta (por defecto el efectivo). Usa closingEntries de packages/shared, la misma lista que guarda la API al cerrar.
 */
export function plannedClosingEntries(day: DayView, choices: CloseChoices): ClosingEntry[] {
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
  return entries.filter((entry) => entry.accountId !== '');
}

/** Lo que sale de cada cuenta con los movimientos que hará el cierre (en positivo). */
export const autoOutByAccount = (day: DayView, choices: CloseChoices): Map<string, number> => closingOutByAccount(plannedClosingEntries(day, choices));

/** Una salida del resumen. `planned` = la hará el cierre (el día sigue abierto). */
export interface OutflowItem {
  account: string;
  note: string | null;
  amount: number;
  planned: boolean;
}

export interface OutflowGroup {
  type: CashEntryType;
  label: string;
  total: number;
  /** De ese total, lo que sale al cerrar el día. */
  planned: number;
  items: OutflowItem[];
}

export interface OutflowSummary {
  groups: OutflowGroup[];
  total: number;
  planned: number;
}

/** No es plata que se va del negocio: un traslado solo la cambia de cuenta y el descuadre se ve en el cuadre. */
const NOT_OUTFLOWS: ReadonlySet<CashEntryType> = new Set(['TRANSFER', 'DISCREPANCY']);

/**
 * «Salidas del día» (decisión del usuario 2026-12-01): en qué salió la plata, agrupada por tipo (pagos de facturas como el
 * arriendo o los servicios, pago al mecánico, gastos, almuerzos…), de la más grande a la más pequeña. `planned` = lo que hará el
 * cierre de un día abierto (un día cerrado ya lo tiene en sus movimientos: se pasa vacío).
 */
export function outflowsByType(day: DayView, planned: readonly ClosingEntry[]): OutflowSummary {
  const accountName = new Map(day.accounts.map((a) => [a.id, a.name]));
  const items: Array<OutflowItem & { type: CashEntryType }> = [
    ...day.entries
      .filter((e) => e.amount < 0 && !NOT_OUTFLOWS.has(e.type))
      .map((e) => ({ type: e.type, account: e.accountName, note: e.note, amount: -e.amount, planned: false })),
    ...planned.map((e) => ({ type: e.type, account: accountName.get(e.accountId) ?? '', note: e.note, amount: -e.amount, planned: true })),
  ];
  const groups = new Map<CashEntryType, OutflowGroup>();
  for (const { type, ...item } of items) {
    const group = groups.get(type) ?? { type, label: CASH_ENTRY_LABELS[type], total: 0, planned: 0, items: [] };
    group.total += item.amount;
    if (item.planned) group.planned += item.amount;
    group.items.push(item);
    groups.set(type, group);
  }
  const sorted = [...groups.values()].sort((a, b) => b.total - a.total || a.label.localeCompare(b.label, 'es'));
  return {
    groups: sorted,
    total: sorted.reduce((sum, g) => sum + g.total, 0),
    planned: sorted.reduce((sum, g) => sum + g.planned, 0),
  };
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

/** Lo que la persona contó (o lo esperado mientras no ha escrito nada) y la diferencia. */
export function countRow(expected: number, typed: string | undefined): { counted: number; difference: number } {
  const counted = typed === undefined || typed === '' ? expected : Number(typed);
  return { counted, difference: discrepancyOf(expected, counted) };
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
