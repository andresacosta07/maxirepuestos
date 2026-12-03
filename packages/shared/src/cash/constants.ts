/**
 * Money that moves an account besides a sale payment. Amounts are stored signed: negative = leaves the account.
 * DISCREPANCY is what the daily count differs from what the books expected (counted - expected).
 */
export const CASH_ENTRY_TYPES = [
  'EXPENSE',
  'FEE',
  'WITHDRAWAL',
  'TRANSFER',
  'LUNCH',
  'MECHANIC_PAY',
  'REFUND',
  'DISCREPANCY',
  'BILL_PAYMENT',
  'SELLER_PAY',
  'MECHANIC_BONUS',
  'OWNER_WITHDRAWAL',
  'PART_PURCHASE',
  'PART_RETURN',
] as const;
export type CashEntryType = (typeof CASH_ENTRY_TYPES)[number];

export const CASH_ENTRY_LABELS: Record<CashEntryType, string> = {
  EXPENSE: 'Gasto',
  FEE: 'Comisión o cargo',
  WITHDRAWAL: 'Retiro',
  TRANSFER: 'Traslado',
  LUNCH: 'Almuerzo',
  MECHANIC_PAY: 'Pago al mecánico',
  REFUND: 'Devolución al cliente',
  DISCREPANCY: 'Descuadre',
  BILL_PAYMENT: 'Pago de factura',
  SELLER_PAY: 'Pago al vendedor',
  MECHANIC_BONUS: 'Bonificación al mecánico',
  OWNER_WITHDRAWAL: 'Pago a los dueños',
  PART_PURCHASE: 'Compra por fuera',
  PART_RETURN: 'Devolución de compra por fuera',
};

/**
 * MANUAL = typed by the administrator (or a bill payment); CLOSE = made by closing the day; MONTH = made by closing the month;
 * SALE = made by a sale (the purchase of an outside part, or its return when the sale is voided): it is undone by voiding the sale.
 */
export const CASH_ENTRY_SOURCES = ['MANUAL', 'CLOSE', 'MONTH', 'SALE'] as const;
export type CashEntrySource = (typeof CASH_ENTRY_SOURCES)[number];

export const CASH_DAY_STATUSES = ['OPEN', 'CLOSED'] as const;
export type CashDayStatus = (typeof CASH_DAY_STATUSES)[number];

/** Types that take money out of the account when typed as a positive amount. */
const OUTFLOW_TYPES: ReadonlySet<CashEntryType> = new Set([
  'EXPENSE',
  'FEE',
  'WITHDRAWAL',
  'LUNCH',
  'MECHANIC_PAY',
  'REFUND',
  'BILL_PAYMENT',
  'SELLER_PAY',
  'MECHANIC_BONUS',
  'OWNER_WITHDRAWAL',
  'PART_PURCHASE',
]);

/** The signed amount to store: outflows negative. TRANSFER legs and DISCREPANCY are already signed by the caller. */
export const signedAmount = (type: CashEntryType, amount: number): number => (OUTFLOW_TYPES.has(type) ? -Math.abs(amount) : amount);
