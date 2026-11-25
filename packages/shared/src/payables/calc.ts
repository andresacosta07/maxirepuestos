import { addDays } from '../cash/calc';

export interface BillLike {
  id: string;
  /** What is still owed. */
  balance: number;
  /** Shop day (YYYY-MM-DD) or null when there is no deadline. */
  dueDate: string | null;
}

/** The order to pay: the earliest deadline first, bills without a deadline last, then the smaller ones. */
export function paymentOrder<T extends BillLike>(bills: readonly T[]): T[] {
  return [...bills].sort((a, b) => {
    if (a.dueDate !== b.dueDate) {
      if (a.dueDate === null) return 1;
      if (b.dueDate === null) return -1;
      return a.dueDate < b.dueDate ? -1 : 1;
    }
    return a.balance - b.balance || a.id.localeCompare(b.id);
  });
}

export interface Coverage {
  /** The available money reaches this bill (paying in the order above). */
  covered: boolean;
  /** How much is missing to pay it (0 when covered). Only the first bill that does not fit shows the real gap. */
  shortfall: number;
}

/**
 * Which bills the available money can pay, in payment order: the money is used from the first bill on, and a bill that does not
 * fit stops the line (a later, smaller one never takes the money of an earlier, more urgent one).
 */
export function coverage(bills: readonly BillLike[], available: number): Map<string, Coverage> {
  const result = new Map<string, Coverage>();
  let accumulated = 0;
  let blocked = false;
  for (const bill of paymentOrder(bills)) {
    accumulated += bill.balance;
    if (!blocked && accumulated <= available) {
      result.set(bill.id, { covered: true, shortfall: 0 });
    } else {
      result.set(bill.id, { covered: false, shortfall: blocked ? bill.balance : accumulated - available });
      blocked = true;
    }
  }
  return result;
}

export type DueState = 'OVERDUE' | 'SOON' | 'LATER' | 'NONE';

/** Days until the deadline (negative = already late). Null without a deadline. */
export function daysUntil(dueDate: string | null, today: string): number | null {
  if (!dueDate) return null;
  return Math.round((Date.parse(`${dueDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}

/** Late, due this week, later, or without a deadline. */
export function dueState(dueDate: string | null, today: string): DueState {
  const days = daysUntil(dueDate, today);
  if (days === null) return 'NONE';
  if (days < 0) return 'OVERDUE';
  return days <= 7 ? 'SOON' : 'LATER';
}

/** The due date of a monthly bill: that day of `month` (YYYY-MM). */
export const dueDateOf = (month: string, dueDay: number): string => `${month}-${String(dueDay).padStart(2, '0')}`;

export const monthOf = (day: string): string => day.slice(0, 7);

export function nextMonth(month: string): string {
  return addDays(`${month}-28`, 5).slice(0, 7);
}
