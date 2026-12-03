/**
 * Lines a sale can have: inventory parts (they take stock), used parts that are not in the inventory, labor, and parts bought
 * outside to resell (OUTSIDE_PART: bought at a cost from an account and sold at a price; no stock).
 */
export const SALE_LINE_TYPES = ['PRODUCT', 'USED_PART', 'LABOR', 'OUTSIDE_PART'] as const;
export type SaleLineType = (typeof SALE_LINE_TYPES)[number];

export const SALE_LINE_LABELS: Record<SaleLineType, string> = {
  PRODUCT: 'Repuesto',
  USED_PART: 'Repuesto de segunda',
  LABOR: 'Mano de obra',
  OUTSIDE_PART: 'Repuesto comprado por fuera',
};

/** OPEN = still owes money (credit); PAID = fully paid; VOID = cancelled by an administrator. */
export const SALE_STATUSES = ['OPEN', 'PAID', 'VOID'] as const;
export type SaleStatus = (typeof SALE_STATUSES)[number];

export const SALE_STATUS_LABELS: Record<SaleStatus, string> = {
  OPEN: 'Con saldo pendiente',
  PAID: 'Pagada',
  VOID: 'Anulada',
};

/** Cash is counted in the day's cash; the rest are accounts (bank, wallets, marketplace). */
export const ACCOUNT_KINDS = ['CASH', 'DIGITAL'] as const;
export type AccountKind = (typeof ACCOUNT_KINDS)[number];

/** Labor is split 50/50 between the mechanic and the shop, always (owner's decision). */
export const MECHANIC_SHARE = 0.5;

export const formatSaleCode = (number: number): string => `VEN-${String(number).padStart(6, '0')}`;

/** Where a sale was made. In Mercado Libre the marketplace keeps a commission, so the real profit is smaller. */
export const SALE_CHANNELS = ['SHOP', 'MERCADO_LIBRE'] as const;
export type SaleChannel = (typeof SALE_CHANNELS)[number];
