import { z } from 'zod';
import { nextMonth } from '../payables/calc';
import { addDays } from './calc';

const id = z.string().trim().min(1).max(64);
const pesos = z.number().int('Usa pesos enteros, sin decimales').min(1, 'Escribe el valor').max(1_000_000_000, 'El valor es demasiado grande');

export const monthParamSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Mes inválido (AAAA-MM)');

/** The mechanic gets a bonus in June and December (the owner decides how much). */
export const isBonusMonth = (month: string): boolean => month.endsWith('-06') || month.endsWith('-12');

export const monthFirstDay = (month: string): string => `${month}-01`;
export const monthLastDay = (month: string): string => addDays(`${nextMonth(month)}-01`, -1);

/** What the month earned and spent. Everything comes from what was recorded (sales, movements, bills paid). */
export interface MonthFigures {
  /** Price minus the cost saved on each line, for the parts sold from the inventory. */
  productsProfit: number;
  /** Used parts: 100 % profit. */
  usedParts: number;
  /** The shop's half of the labor (the mechanic's half is not the shop's profit). */
  laborShop: number;
  /** What Mercado Libre kept. */
  commissions: number;
  expensesMisc: number;
  expensesLunch: number;
  /** Fees and charges typed by hand. */
  expensesFees: number;
  /** Rent, utilities and other bills (supplier invoices are NOT an expense: they are paid with the cost of what was sold). */
  expensesBills: number;
  /** Fletes de la mercancía recibida, con IVA (2026-12-11): gasto del día en que llegó (la plata sale al pagar la factura). */
  expensesFreight: number;
  /** The month's discrepancies (negative = money was missing). */
  discrepancy: number;
}

export const monthExpenses = (f: MonthFigures): number => f.expensesMisc + f.expensesLunch + f.expensesFees + f.expensesBills + f.expensesFreight;

export const monthUtility = (f: MonthFigures): number => f.productsProfit + f.usedParts + f.laborShop - f.commissions - monthExpenses(f) + f.discrepancy;

/** From the utility: the investment stays (500.000 by default), the rest can be shared. A month with no profit shares nothing. */
export function shareOut(utility: number, investmentKeep: number): { kept: number; distributable: number } {
  const available = Math.max(0, utility);
  const kept = Math.min(investmentKeep, available);
  return { kept, distributable: available - kept };
}

/** What is left for the owners after paying the salesperson and the bonus (null when those payments pass what can be shared). */
export function ownerPayOf(utility: number, investmentKeep: number, sellerPay: number, bonus: number): number | null {
  const rest = shareOut(utility, investmentKeep).distributable - sellerPay - bonus;
  return rest < 0 ? null : rest;
}

const payout = z.object({ accountId: id, amount: pesos }).strict();

/** Closing the month: how much the salesperson gets (the owner decides), the mechanic's bonus (June and December) and the owners' pay, each from an account. */
export const monthCloseSchema = z
  .object({ sellerPay: payout.optional(), mechanicBonus: payout.optional(), owner: z.array(payout).max(10).default([]) })
  .strict()
  .refine((v) => new Set(v.owner.map((o) => o.accountId)).size === v.owner.length, { path: ['owner'], message: 'Hay una cuenta repetida' });
export type MonthCloseInput = z.infer<typeof monthCloseSchema>;
