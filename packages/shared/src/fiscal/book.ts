import { z } from 'zod';
import { daysBetween } from '../cash/calc';
import { monthFirstDay, monthLastDay } from '../cash/month';

/**
 * LIBRO FISCAL (Colombia, the owner's format): one row per day of the month with the day's income (the real sale price of the
 * products marked for the book) and its purchases (supplier invoices of goods, on the day they were generated), the day's balance
 * (income − purchases) and the month's totals.
 */
export const INCOME_DETAIL = 'Venta productos';
export const PURCHASE_DETAIL = 'Compra mercancía';

export const fiscalMonthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Mes inválido (AAAA-MM)');

/** Money of one day. `detail` = extra text for the purchases (the suppliers paid). */
export interface FiscalAmount {
  day: string;
  amount: number;
  detail?: string;
}

export interface FiscalBookRow {
  day: string;
  dayOfMonth: number;
  incomeDetail: string;
  income: number;
  purchases: number;
  purchaseDetail: string;
  balance: number;
}

export interface FiscalBook {
  month: string;
  rows: FiscalBookRow[];
  totals: { income: number; purchases: number; balance: number };
}

function byDay(items: readonly FiscalAmount[]): Map<string, { amount: number; details: Set<string> }> {
  const map = new Map<string, { amount: number; details: Set<string> }>();
  for (const item of items) {
    const current = map.get(item.day) ?? { amount: 0, details: new Set<string>() };
    current.amount += item.amount;
    if (item.detail) current.details.add(item.detail);
    map.set(item.day, current);
  }
  return map;
}

export function buildFiscalBook(month: string, incomes: readonly FiscalAmount[], purchases: readonly FiscalAmount[]): FiscalBook {
  const income = byDay(incomes);
  const bought = byDay(purchases);
  const rows = daysBetween(monthFirstDay(month), monthLastDay(month)).map((day) => {
    const inDay = income.get(day)?.amount ?? 0;
    const outDay = bought.get(day);
    const out = outDay?.amount ?? 0;
    const who = [...(outDay?.details ?? [])].sort((a, b) => a.localeCompare(b, 'es'));
    return {
      day,
      dayOfMonth: Number(day.slice(8, 10)),
      incomeDetail: inDay > 0 ? INCOME_DETAIL : '',
      income: inDay,
      purchases: out,
      purchaseDetail: out > 0 ? (who.length > 0 ? `${PURCHASE_DETAIL} · ${who.join(', ')}` : PURCHASE_DETAIL) : '',
      balance: inDay - out,
    };
  });
  const totalIncome = rows.reduce((sum, r) => sum + r.income, 0);
  const totalPurchases = rows.reduce((sum, r) => sum + r.purchases, 0);
  return { month, rows, totals: { income: totalIncome, purchases: totalPurchases, balance: totalIncome - totalPurchases } };
}
