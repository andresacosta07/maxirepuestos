/** What the shop owes. Supplier invoices are NOT an expense: they are paid with the cost of what was sold. */
export const PAYABLE_KINDS = ['SUPPLIER_INVOICE', 'RENT', 'UTILITY', 'OTHER'] as const;
export type PayableKind = (typeof PAYABLE_KINDS)[number];

export const PAYABLE_KIND_LABELS: Record<PayableKind, string> = {
  SUPPLIER_INVOICE: 'Factura de proveedor',
  RENT: 'Arriendo',
  UTILITY: 'Servicio',
  OTHER: 'Otro pago',
};

/** Bills that repeat every month. */
export const RECURRING_KINDS = ['RENT', 'UTILITY', 'OTHER'] as const satisfies readonly PayableKind[];
export type RecurringKind = (typeof RECURRING_KINDS)[number];

/** The menu warns about the bills that are late or due within this many days (before the deadline). */
export const PAYABLE_ALERT_DAYS = 5;

/** OPEN = something is still owed; PAID = fully paid; VOID = cancelled (it was a mistake). */
export const PAYABLE_STATUSES = ['OPEN', 'PAID', 'VOID'] as const;
export type PayableStatus = (typeof PAYABLE_STATUSES)[number];

export const PAYABLE_STATUS_LABELS: Record<PayableStatus, string> = {
  OPEN: 'Por pagar',
  PAID: 'Pagada',
  VOID: 'Anulada',
};
