import { lineTotal, saleCreateSchema, saleTotals, type SaleChannel, type SaleLineType } from '@maxi/shared';

/** One line of the sale being built. PRODUCT lines remember the list price and the stock they were added with. */
export interface DraftLine {
  key: string;
  type: SaleLineType;
  productId?: string;
  /** What the person sees for a part ("MONROE G7312"). */
  label: string;
  /** Free text for used parts and labor. */
  description: string;
  quantity: number;
  unitPrice: number;
  listPrice?: number;
  stock?: number;
}

export interface DraftPayment {
  key: string;
  accountId: string;
  amount: number;
}

export interface DraftCustomer {
  customerName: string;
  customerPhone: string;
  vehiclePlate: string;
  vehicleModel: string;
  notes: string;
}

export interface Draft {
  /** Who gets the mechanic's half when there is labor. Empty = the default mechanic. */
  mechanicId: string;
  /** Where it is sold. In Mercado Libre the marketplace keeps commission out of the (single, full) payment. */
  channel: SaleChannel;
  commission: number;
  lines: DraftLine[];
  payments: DraftPayment[];
  customer: DraftCustomer;
}

export const EMPTY_CUSTOMER: DraftCustomer = { customerName: '', customerPhone: '', vehiclePlate: '', vehicleModel: '', notes: '' };
export const EMPTY_DRAFT: Draft = { mechanicId: '', channel: 'SHOP', commission: 0, lines: [], payments: [], customer: EMPTY_CUSTOMER };

let counter = 0;
const nextKey = (): string => `k${(counter += 1)}`;

export interface PartToAdd {
  id: string;
  label: string;
  salePrice: number;
  stockOnHand: number;
}

/** Adds a part (or one more unit of it, never above the stock). A part with no stock is not added. */
export function addProduct(lines: readonly DraftLine[], part: PartToAdd): DraftLine[] {
  if (part.stockOnHand <= 0) return [...lines];
  const existing = lines.find((l) => l.productId === part.id);
  if (existing) return lines.map((l) => (l === existing ? { ...l, quantity: Math.min(l.quantity + 1, part.stockOnHand), stock: part.stockOnHand } : l));
  return [
    ...lines,
    {
      key: nextKey(),
      type: 'PRODUCT',
      productId: part.id,
      label: part.label,
      description: '',
      quantity: 1,
      unitPrice: part.salePrice,
      listPrice: part.salePrice,
      stock: part.stockOnHand,
    },
  ];
}

/** An empty used-part or labor line for the person to fill in. */
export function addManual(lines: readonly DraftLine[], type: Exclude<SaleLineType, 'PRODUCT'>): DraftLine[] {
  return [...lines, { key: nextKey(), type, label: '', description: '', quantity: 1, unitPrice: 0 }];
}

export function updateLine(lines: readonly DraftLine[], key: string, patch: Partial<Pick<DraftLine, 'description' | 'quantity' | 'unitPrice'>>): DraftLine[] {
  return lines.map((l) => (l.key === key ? { ...l, ...patch } : l));
}

/** Quantity × price (labor counts as one). */
export const lineTotalOf = (line: DraftLine): number => lineTotal(line);

export const removeLine = (lines: readonly DraftLine[], key: string): DraftLine[] => lines.filter((l) => l.key !== key);

/** Adds a payment for what is still owed (or the given amount), or merges it into the same account's payment. */
export function addPayment(payments: readonly DraftPayment[], accountId: string, amount: number): DraftPayment[] {
  if (amount <= 0) return [...payments];
  const existing = payments.find((p) => p.accountId === accountId);
  if (existing) return payments.map((p) => (p === existing ? { ...p, amount: p.amount + amount } : p));
  return [...payments, { key: nextKey(), accountId, amount }];
}

export const updatePayment = (payments: readonly DraftPayment[], key: string, amount: number): DraftPayment[] =>
  payments.map((p) => (p.key === key ? { ...p, amount } : p));

export const removePayment = (payments: readonly DraftPayment[], key: string): DraftPayment[] => payments.filter((p) => p.key !== key);

export function draftTotals(draft: Draft) {
  const totals = saleTotals(draft.lines);
  // Mercado Libre pays the whole sale through the one account that was chosen.
  const paid = draft.channel === 'MERCADO_LIBRE' ? (draft.payments.length > 0 ? totals.total : 0) : draft.payments.reduce((sum, p) => sum + p.amount, 0);
  return { ...totals, paid, balance: totals.total - paid };
}

/** The body the API expects (the API validates it again: the web only helps the person fix mistakes early). */
export function toSaleInput(draft: Draft): Record<string, unknown> {
  return {
    lines: draft.lines.map((l) =>
      l.type === 'PRODUCT'
        ? { type: l.type, productId: l.productId, quantity: l.quantity, unitPrice: l.unitPrice }
        : l.type === 'USED_PART'
          ? { type: l.type, description: l.description, quantity: l.quantity, unitPrice: l.unitPrice }
          : { type: l.type, description: l.description, unitPrice: l.unitPrice },
    ),
    mechanicId: draft.mechanicId,
    channel: draft.channel,
    commission: draft.channel === 'MERCADO_LIBRE' ? draft.commission : 0,
    payments:
      draft.channel === 'MERCADO_LIBRE'
        ? draft.payments.slice(0, 1).map((p) => ({ accountId: p.accountId, amount: saleTotals(draft.lines).total }))
        : draft.payments.map((p) => ({ accountId: p.accountId, amount: p.amount })),
    ...draft.customer,
  };
}

/** Messages by field ("customerName", "payments", "lines"…), using the same rules as the API. Empty = ready to save. */
export function draftErrors(draft: Draft): Record<string, string> {
  const result = saleCreateSchema.safeParse(toSaleInput(draft));
  if (result.success) return {};
  const errors: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const field = issue.path.length > 2 ? `line-${String(issue.path[1])}` : String(issue.path[0] ?? 'lines');
    errors[field] ??= issue.message;
  }
  return errors;
}

/** Mercado Libre is paid in full by one account: this replaces whatever payments there were. */
export function payAllWith(payments: readonly DraftPayment[], accountId: string, total: number): DraftPayment[] {
  return total > 0 ? [{ key: payments[0]?.key ?? nextKey(), accountId, amount: total }] : [];
}

/** The real profit of a sale: what the parts earned (asked to the server per line), the used parts and the shop's half of the labor, minus the commission. */
export function realProfit(draft: Draft, partProfitByLine: Map<string, number | undefined>): number | null {
  let parts = 0;
  for (const line of draft.lines) {
    if (line.type !== 'PRODUCT') continue;
    const profit = partProfitByLine.get(line.key);
    if (profit === undefined) return null; // still loading
    parts += profit * line.quantity;
  }
  const totals = saleTotals(draft.lines);
  const usedParts = draft.lines.filter((l) => l.type === 'USED_PART').reduce((sum, l) => sum + lineTotal(l), 0);
  return parts + usedParts + totals.shopLaborTotal - (draft.channel === 'MERCADO_LIBRE' ? draft.commission : 0);
}
