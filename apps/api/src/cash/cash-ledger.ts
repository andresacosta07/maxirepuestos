import { UnprocessableEntityException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { addDays, bogotaDay, formatSaleCode, insufficientFunds } from '@maxi/shared';

export type Db = Prisma.TransactionClient;

// Colombia has no daylight saving time: Bogotá is always UTC-5.
export const startOfDay = (day: string): Date => new Date(`${day}T00:00:00.000-05:00`);
export const endOfDay = (day: string): Date => new Date(`${day}T23:59:59.999-05:00`);

/** The settings row always exists (the migration creates it). */
export const readSettings = (db: Db) => db.cashSettings.upsert({ where: { id: 'main' }, update: {}, create: { id: 'main' } });

const add = (map: Map<string, number>, key: string, value: number): void => {
  map.set(key, (map.get(key) ?? 0) + value);
};

/**
 * What each account held at the START of `day`: the opening balance plus every sale payment and every (not voided) movement since
 * the books started. A closed day's discrepancy is one of those movements, so closing leaves the books equal to what was counted.
 */
export async function balancesAtStartOf(db: Db, openingDate: string, day: string): Promise<Map<string, number>> {
  const balances = new Map<string, number>();
  for (const opening of await db.accountOpening.findMany()) add(balances, opening.accountId, opening.amount);
  const payments = await db.salePayment.groupBy({
    by: ['accountId'],
    where: { createdAt: { gte: startOfDay(openingDate), lt: startOfDay(day) } },
    _sum: { amount: true, fee: true },
  });
  for (const row of payments) add(balances, row.accountId, (row._sum.amount ?? 0) - (row._sum.fee ?? 0));
  const entries = await db.cashEntry.groupBy({
    by: ['accountId'],
    where: { voidedAt: null, day: { gte: openingDate, lt: day } },
    _sum: { amount: true },
  });
  for (const row of entries) add(balances, row.accountId, row._sum.amount ?? 0);
  return balances;
}

/**
 * SIN SALDO NO SALE PLATA (decisión del usuario 2026-12-01). `outflows` = lo que va a salir de cada cuenta (positivo) con un
 * movimiento del `day`. Lo que tiene la cuenta es lo MENOR entre su saldo al final de ese día y su saldo de hoy (todo lo
 * registrado hasta ahora), para que ni ese día ni hoy queden en negativo. Se llama dentro de la MISMA transacción que guarda la
 * salida, antes de guardarla. El cierre del día no pasa por aquí: lo que importa ahí es lo contado.
 */
export async function assertFunds(db: Db, openingDate: string, day: string, outflows: ReadonlyMap<string, number>): Promise<void> {
  if (outflows.size === 0) return;
  const today = bogotaDay(new Date());
  const endOfThatDay = await balancesAtStartOf(db, openingDate, addDays(day, 1));
  const now = day >= today ? endOfThatDay : await balancesAtStartOf(db, openingDate, addDays(today, 1));
  const accounts = await db.paymentAccount.findMany({ where: { id: { in: [...outflows.keys()] } }, select: { id: true, name: true } });
  const names = new Map(accounts.map((a) => [a.id, a.name]));
  for (const [accountId, amount] of outflows) {
    const available = Math.min(endOfThatDay.get(accountId) ?? 0, now.get(accountId) ?? 0);
    const problem = insufficientFunds(names.get(accountId) ?? 'La cuenta', available, amount);
    if (problem) throw new UnprocessableEntityException(problem);
  }
}

/** Sale payments that reached each account during `day` (a Mercado Libre payment arrives minus the marketplace's commission). */
export async function paymentsOfDay(db: Db, day: string): Promise<Map<string, number>> {
  const rows = await db.salePayment.groupBy({
    by: ['accountId'],
    where: { createdAt: { gte: startOfDay(day), lte: endOfDay(day) } },
    _sum: { amount: true, fee: true },
  });
  return new Map(rows.map((row) => [row.accountId, (row._sum.amount ?? 0) - (row._sum.fee ?? 0)]));
}

/** What the marketplace kept in commissions from the payments of `day`. */
export async function marketplaceFeesOfDay(db: Db, day: string): Promise<number> {
  const total = await db.salePayment.aggregate({ where: { createdAt: { gte: startOfDay(day), lte: endOfDay(day) } }, _sum: { fee: true } });
  return total._sum.fee ?? 0;
}

export interface DayWork {
  /** What the mechanics are paid for the day (the half of the labor of the day's sales that are not voided). */
  mechanics: Array<{ mechanicId: string; name: string; amount: number; salesCount: number }>;
  /** Voided sales of the day that were already paid: the money goes back to the customer. */
  refunds: Array<{ saleId: string; code: string; customerName: string | null; amount: number }>;
  sales: { count: number; total: number; labor: number; mechanic: number; creditCount: number; creditPending: number };
}

export async function workOfDay(db: Db, day: string): Promise<DayWork> {
  const sales = await db.sale.findMany({
    where: { createdAt: { gte: startOfDay(day), lte: endOfDay(day) }, status: { not: 'VOID' } },
    select: { total: true, paidTotal: true, laborTotal: true, mechanicTotal: true, mechanicId: true },
  });
  const onCredit = sales.filter((s) => s.total > s.paidTotal);
  const byMechanic = new Map<string, { amount: number; salesCount: number }>();
  for (const sale of sales) {
    if (sale.mechanicTotal <= 0 || !sale.mechanicId) continue;
    const current = byMechanic.get(sale.mechanicId) ?? { amount: 0, salesCount: 0 };
    byMechanic.set(sale.mechanicId, { amount: current.amount + sale.mechanicTotal, salesCount: current.salesCount + 1 });
  }
  const mechanics = await db.mechanic.findMany({ where: { id: { in: [...byMechanic.keys()] } }, select: { id: true, name: true } });
  const names = new Map(mechanics.map((m) => [m.id, m.name]));

  const voided = await db.sale.findMany({
    where: {
      status: 'VOID',
      paidTotal: { gt: 0 },
      voidedAt: { gte: startOfDay(day), lte: endOfDay(day) },
      cashEntries: { none: { type: 'REFUND', voidedAt: null } },
    },
    select: { id: true, number: true, customerName: true, payments: { select: { amount: true, fee: true } } },
    orderBy: { number: 'asc' },
  });
  return {
    mechanics: [...byMechanic].map(([mechanicId, value]) => ({ mechanicId, name: names.get(mechanicId) ?? 'Mecánico', ...value })),
    // What really came into the accounts (net of any marketplace commission) is what goes back.
    refunds: voided.map((sale) => ({
      saleId: sale.id,
      code: formatSaleCode(sale.number),
      customerName: sale.customerName,
      amount: sale.payments.reduce((sum, p) => sum + p.amount - p.fee, 0),
    })),
    sales: {
      count: sales.length,
      total: sales.reduce((sum, s) => sum + s.total, 0),
      labor: sales.reduce((sum, s) => sum + s.laborTotal, 0),
      /** The mechanic's half of the labor (the shop keeps the odd peso). */
      mechanic: sales.reduce((sum, s) => sum + s.mechanicTotal, 0),
      /** Sales of this day that are still not fully paid (credit): how many and what is still owed of them. */
      creditCount: onCredit.length,
      creditPending: onCredit.reduce((sum, s) => sum + s.total - s.paidTotal, 0),
    },
  };
}
