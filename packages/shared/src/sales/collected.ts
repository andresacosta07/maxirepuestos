/**
 * LO COBRADO POR CUENTA (pestaña «Ventas realizadas», decisión del usuario 2026-12-01): cuánto entró a cada cuenta en un
 * período, para comparar fácil con el cierre de caja. Sigue la MISMA regla del cierre (`paymentsOfDay`): cuenta los pagos por
 * el DÍA EN QUE SE RECIBIERON (también los abonos de ventas de días anteriores) y, en Mercado Libre, lo que entra es el neto
 * (pago − comisión).
 */
import { z } from 'zod';
import { daysBetween } from '../cash/calc';

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida (AAAA-MM-DD)');

/** Período de lo cobrado (días de Bogotá); hasta un año. */
export const salesCollectedQuerySchema = z
  .object({ from: day, to: day })
  .strict()
  .refine((q) => q.from <= q.to, { path: ['from'], message: 'La fecha «desde» no puede ser posterior a «hasta»' })
  .refine((q) => daysBetween(q.from, q.to).length <= 366, { path: ['to'], message: 'El rango puede ser de hasta un año' });
export type SalesCollectedQuery = z.infer<typeof salesCollectedQuerySchema>;

/** Un pago recibido, con su cuenta, el día (Bogotá) en que se hizo la venta y si la venta se anuló. */
export interface CollectedPayment {
  accountId: string;
  accountName: string;
  accountKind: string;
  sortOrder: number;
  amount: number;
  fee: number;
  saleDay: string;
  saleVoided: boolean;
}

/**
 * El CUADRE entre lo vendido y lo que entró a las cuentas en el período, para que se entienda la diferencia. Siempre se cumple:
 * vendido − quedó a crédito + abonos de ventas anteriores + pagado en ventas anuladas − comisiones = entró a las cuentas.
 */
export interface CollectedReconciliation {
  /** Total de las ventas NO anuladas hechas en el período. */
  sold: number;
  salesCount: number;
  /** De esas ventas, lo que no se pagó dentro del período (quedó a crédito). */
  credit: number;
  /** Pagos recibidos en el período de ventas hechas ANTES (abonos): entraron, aunque la venta no esté en la lista. */
  earlier: number;
  earlierPayments: number;
  /** Pagos recibidos de ventas del período que luego se anularon: entraron; la devolución sale en el cierre de caja. */
  voided: number;
  /** Lo que se quedó Mercado Libre. */
  fees: number;
  /** Lo que entró a las cuentas. */
  net: number;
}

export interface CollectedByAccount {
  accountId: string;
  name: string;
  kind: string;
  /** Cuántos pagos recibió. */
  payments: number;
  /** Lo que pagaron los clientes. */
  amount: number;
  /** Lo que se quedó Mercado Libre. */
  fee: number;
  /** Lo que de verdad entró a la cuenta (amount − fee): es lo que compara el cierre de caja. */
  net: number;
}

export interface SalesCollected {
  from: string;
  to: string;
  /** En el orden de las cuentas (como en el cierre); solo las que recibieron algo. */
  accounts: CollectedByAccount[];
  total: { payments: number; amount: number; fee: number; net: number };
  reconciliation: CollectedReconciliation;
}

/**
 * Suma lo cobrado por cuenta y arma el cuadre con lo vendido (función pura, con pruebas). `sold` = total y número de las
 * ventas NO anuladas hechas en el período.
 */
export function collectedByAccount(payments: readonly CollectedPayment[], from: string, to: string, sold: { total: number; count: number }): SalesCollected {
  const byAccount = new Map<string, CollectedByAccount & { sortOrder: number }>();
  let earlier = 0;
  let earlierPayments = 0;
  let voided = 0;
  let paidOfSold = 0;
  for (const p of payments) {
    const row = byAccount.get(p.accountId) ?? {
      accountId: p.accountId,
      name: p.accountName,
      kind: p.accountKind,
      sortOrder: p.sortOrder,
      payments: 0,
      amount: 0,
      fee: 0,
      net: 0,
    };
    row.payments += 1;
    row.amount += p.amount;
    row.fee += p.fee;
    row.net += p.amount - p.fee;
    byAccount.set(p.accountId, row);
    if (p.saleDay < from) {
      earlier += p.amount;
      earlierPayments += 1;
    } else if (p.saleVoided) voided += p.amount;
    else paidOfSold += p.amount;
  }
  const accounts = [...byAccount.values()]
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'es'))
    .map(({ sortOrder: _sortOrder, ...rest }) => rest);
  const sum = (key: 'payments' | 'amount' | 'fee' | 'net') => accounts.reduce((total, a) => total + a[key], 0);
  const total = { payments: sum('payments'), amount: sum('amount'), fee: sum('fee'), net: sum('net') };
  const reconciliation: CollectedReconciliation = {
    sold: sold.total,
    salesCount: sold.count,
    credit: sold.total - paidOfSold,
    earlier,
    earlierPayments,
    voided,
    fees: total.fee,
    net: total.net,
  };
  return { from, to, accounts, total, reconciliation };
}

/** Cómo se pagó UNA venta: el total por cuenta (lo que pagó el cliente), en el orden de los pagos. */
export function paidByAccount(
  payments: ReadonlyArray<{ amount: number; account: { id: string; name: string } }>,
): Array<{ accountId: string; account: string; amount: number }> {
  const byAccount = new Map<string, { accountId: string; account: string; amount: number }>();
  for (const p of payments) {
    const row = byAccount.get(p.account.id) ?? { accountId: p.account.id, account: p.account.name, amount: 0 };
    row.amount += p.amount;
    byAccount.set(p.account.id, row);
  }
  return [...byAccount.values()];
}
