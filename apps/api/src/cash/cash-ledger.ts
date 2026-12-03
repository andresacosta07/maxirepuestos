import { UnprocessableEntityException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { addDays, bogotaDay, formatSaleCode, insufficientFunds } from '@maxi/shared';
import { endOfDay, startOfDay } from '../common/day-range';

export type Db = Prisma.TransactionClient;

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

/** Una cantidad de plata por cuenta, para listas pequeñas en la respuesta. */
type PerAccount = Array<{ accountId: string; amount: number }>;

const listOf = (map: Map<string, number>): PerAccount => [...map].filter(([, amount]) => amount !== 0).map(([accountId, amount]) => ({ accountId, amount }));

export interface CancelledSale {
  saleId: string;
  /** Lo que entró a cada cuenta (neto de comisión) por los pagos de la venta. */
  paid: PerAccount;
  /** Lo que salió de cada cuenta por repuestos comprados por fuera de esa venta. */
  purchases: PerAccount;
  /** Lo que volvió a cada cuenta cuando el proveedor devolvió esas compras. */
  returns: PerAccount;
  /** Las devoluciones al cliente ya hechas (día cerrado); con el día abierto aún no existen. */
  refunds: PerAccount;
}

/**
 * Ventas que se HICIERON y se ANULARON el mismo `day` (decisión del usuario 2026-12-03: deben verse como si nunca hubieran pasado).
 * Solo sirve para MOSTRAR: los libros siguen completos (pago, compra, devolución) y la pantalla resta lo que se cancela entre sí.
 */
export async function cancelledSalesOfDay(db: Db, day: string): Promise<CancelledSale[]> {
  const range = { gte: startOfDay(day), lte: endOfDay(day) };
  const sales = await db.sale.findMany({
    where: { status: 'VOID', createdAt: range, voidedAt: range },
    select: {
      id: true,
      payments: { select: { accountId: true, amount: true, fee: true } },
      cashEntries: {
        where: { voidedAt: null, type: { in: ['PART_PURCHASE', 'PART_RETURN', 'REFUND'] } },
        select: { type: true, accountId: true, amount: true },
      },
    },
    orderBy: { number: 'asc' },
  });
  return sales.map((sale) => {
    const paid = new Map<string, number>();
    for (const p of sale.payments) add(paid, p.accountId, p.amount - p.fee);
    const of = (type: string): Map<string, number> => {
      const total = new Map<string, number>();
      for (const e of sale.cashEntries.filter((x) => x.type === type)) add(total, e.accountId, Math.abs(e.amount));
      return total;
    };
    return { saleId: sale.id, paid: listOf(paid), purchases: listOf(of('PART_PURCHASE')), returns: listOf(of('PART_RETURN')), refunds: listOf(of('REFUND')) };
  });
}

/** La cuenta donde más plata entró (neto) de una venta; en empate, la primera. null si no hay pagos. */
function mainPaymentAccount(payments: ReadonlyArray<{ accountId: string; amount: number; fee: number }>): string | null {
  const byAccount = new Map<string, number>();
  for (const p of payments) add(byAccount, p.accountId, p.amount - p.fee);
  let best: string | null = null;
  for (const [accountId, amount] of byAccount) if (best === null || amount > (byAccount.get(best) ?? 0)) best = accountId;
  return best;
}

/**
 * Lo que entró a cada cuenta por ventas hechas y anuladas el MISMO día y cuya devolución al cliente aún no se hace (se hace al cerrar
 * el día). Las tarjetas de saldo lo descuentan para mostrar el valor original, como si esa venta nunca hubiera pasado (decisión del
 * usuario 2026-12-03). Es solo presentación: los libros siguen completos.
 */
export async function pendingCancelledPayments(db: Db): Promise<Map<string, number>> {
  const sales = await db.sale.findMany({
    where: { status: 'VOID', paidTotal: { gt: 0 }, voidedAt: { not: null }, cashEntries: { none: { type: 'REFUND', voidedAt: null } } },
    select: { createdAt: true, voidedAt: true, payments: { select: { accountId: true, amount: true, fee: true } } },
  });
  const pending = new Map<string, number>();
  for (const sale of sales) {
    if (!sale.voidedAt || bogotaDay(sale.createdAt) !== bogotaDay(sale.voidedAt)) continue;
    for (const p of sale.payments) add(pending, p.accountId, p.amount - p.fee);
  }
  return pending;
}

export interface DayWork {
  /** What the mechanics are paid for the day (the half of the labor of the day's sales that are not voided). */
  mechanics: Array<{ mechanicId: string; name: string; amount: number; salesCount: number }>;
  /** Voided sales of the day that were already paid: the money goes back to the customer (by default from the account they paid with). */
  refunds: Array<{ saleId: string; code: string; customerName: string | null; amount: number; paidAccountId: string | null }>;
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
    select: { id: true, number: true, customerName: true, payments: { select: { accountId: true, amount: true, fee: true } } },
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
      paidAccountId: mainPaymentAccount(sale.payments),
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
