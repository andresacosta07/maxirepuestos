import { addDays, discrepancyOf, expectedBalance, lunchCount, type AccountFlow } from '@maxi/shared';
import type { DayAccount, DayView } from './cashQueries';

export interface CloseChoices {
  lunchSeller: boolean;
  lunchMechanic: boolean;
  /** For each voided sale of the day: which account the refund comes out of. */
  refundAccounts: Record<string, string>;
}

/** The movements that closing the day will make (before they exist): the mechanic's pay and lunch from the cash, each refund from its account. */
export function autoOutByAccount(day: DayView, choices: CloseChoices): Map<string, number> {
  const out = new Map<string, number>();
  const add = (accountId: string, amount: number) => out.set(accountId, (out.get(accountId) ?? 0) + amount);
  const cash = day.accounts.find((a) => a.kind === 'CASH' && a.isActive);
  if (cash) {
    for (const m of day.mechanics) add(cash.id, m.amount);
    add(cash.id, day.lunchAmount * lunchCount(day.day, { seller: choices.lunchSeller, mechanic: choices.lunchMechanic }));
  }
  for (const refund of day.refunds) {
    const accountId = choices.refundAccounts[refund.saleId] ?? cash?.id;
    if (accountId) add(accountId, refund.amount);
  }
  return out;
}

/** What the books expect in the account at the end of the day. A closed day shows the saved figure. */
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

/** What the person counted (or the expected figure while they have not typed anything) and the difference. */
export function countRow(expected: number, typed: string | undefined): { counted: number; difference: number } {
  const counted = typed === undefined || typed === '' ? expected : Number(typed);
  return { counted, difference: discrepancyOf(expected, counted) };
}

/** The days the screen can show: from the books' first day to today. */
export const dayBounds = (openingDate: string, today: string) => ({ min: openingDate, max: today });
export const previousDay = (day: string, min: string): string => (day > min ? addDays(day, -1) : day);
export const followingDay = (day: string, max: string): string => (day < max ? addDays(day, 1) : day);

const dayFormat = new Intl.DateTimeFormat('es-CO', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
/** "2026-11-24" -> "martes, 24 de noviembre de 2026" (the day is a calendar date, not an instant). */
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

/** One row of the cuadre per account: open day = what the books expect now (and what was typed); closed day = the saved snapshot. */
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
