import {
  addDays,
  closingEntries,
  closingOutByAccount,
  discrepancyOf,
  expectedBalance,
  insufficientFunds,
  type AccountFlow,
  type ClosingEntry,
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
 * La cuenta de la que sale una devolución: la que la persona eligió; si no eligió, la cuenta donde el cliente pagó (decisión del
 * usuario 2026-12-03: si pagó por Cuenta Juan, la devolución no debe salir del efectivo); y si esa ya no está activa, el efectivo.
 */
export function refundAccountOf(day: DayView, refund: DayView['refunds'][number], chosen: Record<string, string>): string {
  const cashId = day.accounts.find((a) => a.kind === 'CASH' && a.isActive)?.id ?? '';
  const paidWith = day.accounts.find((a) => a.id === refund.paidAccountId && a.isActive)?.id;
  return chosen[refund.saleId] ?? paidWith ?? cashId;
}

/** Los movimientos que hará el cierre (antes de que existan), con la misma lista de packages/shared que guarda la API al cerrar. */
function closingPreview(day: DayView, choices: CloseChoices): ClosingEntry[] {
  const cashId = day.accounts.find((a) => a.kind === 'CASH' && a.isActive)?.id ?? '';
  return closingEntries({
    day: day.day,
    cashAccountId: cashId,
    lunchAmount: day.lunchAmount,
    lunchSeller: choices.lunchSeller,
    lunchMechanic: choices.lunchMechanic,
    mechanics: day.mechanics,
    refunds: day.refunds.map((refund) => ({ ...refund, accountId: refundAccountOf(day, refund, choices.refundAccounts) })),
  });
}

/**
 * Lo que sale de cada cuenta con los movimientos que hará el cierre: el pago al mecánico y el almuerzo del efectivo y cada
 * devolución de su cuenta (por defecto, donde pagó el cliente).
 */
export function autoOutByAccount(day: DayView, choices: CloseChoices): Map<string, number> {
  // Sin cuenta de efectivo activa la API no deja cerrar: lo que saldría del efectivo no se muestra en ninguna cuenta.
  return closingOutByAccount(closingPreview(day, choices).filter((entry) => entry.accountId !== ''));
}

/** El almuerzo que registrará el cierre según lo marcado (0 con el día cerrado: ya está en sus movimientos). */
export function pendingLunch(day: DayView, choices: CloseChoices): number {
  if (day.status === 'CLOSED') return 0;
  return closingPreview(day, choices)
    .filter((entry) => entry.type === 'LUNCH')
    .reduce((sum, entry) => sum + Math.abs(entry.amount), 0);
}

/** Lo que se oculta de cada cuenta en el cuadre porque se canceló dentro del mismo día. */
export interface HiddenFlow {
  salesIn: Map<string, number>;
  entriesIn: Map<string, number>;
  out: Map<string, number>;
}

type PerAccount = ReadonlyArray<{ accountId: string; amount: number }>;

const addTo = (map: Map<string, number>, key: string, value: number): void => {
  map.set(key, (map.get(key) ?? 0) + value);
};

/** Lo que se cancela entre `a` y `b` en cada cuenta: lo MENOR de los dos, para no esconder una diferencia real entre cuentas. */
function cancelling(a: PerAccount, b: PerAccount): Array<[string, number]> {
  const other = new Map(b.map((x) => [x.accountId, x.amount]));
  return a.map((x): [string, number] => [x.accountId, Math.min(x.amount, other.get(x.accountId) ?? 0)]).filter(([, n]) => n > 0);
}

/**
 * VENTA HECHA Y ANULADA EL MISMO DÍA = COMO SI NUNCA HUBIERA PASADO (decisión del usuario 2026-12-03). En el cuadre y en «Cobrado
 * hoy» se resta lo que se cancela entre sí: el pago contra la devolución al cliente (con el día abierto, la que hará el cierre desde
 * la cuenta elegida) y la compra por fuera contra la devolución de esa compra. Es solo presentación: el «Esperado» no cambia
 * (se resta igual de entradas y salidas) y los libros siguen completos.
 */
export function hiddenFlow(day: DayView, choices: CloseChoices): HiddenFlow {
  const hidden: HiddenFlow = { salesIn: new Map(), entriesIn: new Map(), out: new Map() };
  for (const sale of day.cancelledSales) {
    const pending = day.refunds.find((r) => r.saleId === sale.saleId);
    const refunds: PerAccount = pending ? [{ accountId: refundAccountOf(day, pending, choices.refundAccounts), amount: pending.amount }] : sale.refunds;
    for (const [accountId, n] of cancelling(sale.paid, refunds)) {
      addTo(hidden.salesIn, accountId, n);
      addTo(hidden.out, accountId, n);
    }
    for (const [accountId, n] of cancelling(sale.purchases, sale.returns)) {
      addTo(hidden.out, accountId, n);
      addTo(hidden.entriesIn, accountId, n);
    }
  }
  return hidden;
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
export function buildCountRows(day: DayView, autoOut: Map<string, number>, typed: Record<string, string>, hidden: HiddenFlow): CountRow[] {
  return day.accounts.map((account) => {
    const saved = account.snapshot;
    const expected = expectedFor(account, autoOut);
    const { counted, difference } = saved ? { counted: saved.counted, difference: saved.difference } : countRow(expected, typed[account.id]);
    return {
      account,
      openingBalance: account.openingBalance,
      salesIn: account.salesIn - (hidden.salesIn.get(account.id) ?? 0),
      entriesIn: (saved ? saved.otherIn : account.manualIn) - (hidden.entriesIn.get(account.id) ?? 0),
      out: (saved ? saved.out : account.manualOut + (autoOut.get(account.id) ?? 0)) - (hidden.out.get(account.id) ?? 0),
      expected,
      counted,
      difference,
    };
  });
}
