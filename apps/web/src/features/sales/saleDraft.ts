import { lineTotal, saleCreateSchema, saleProfit, saleTotals, type SaleChannel, type SaleLineType } from '@maxi/shared';

/** Una línea de la venta que se arma. Las líneas PRODUCT recuerdan el precio de lista y el stock con que se agregaron. */
export interface DraftLine {
  key: string;
  type: SaleLineType;
  productId?: string;
  /** El nombre del repuesto en grande (categoría · aplicación). */
  label: string;
  /** Debajo, en pequeño: marca, referencia, posición y lado. */
  detail?: string;
  /** Texto libre para repuestos de segunda y mano de obra. */
  description: string;
  quantity: number;
  unitPrice: number;
  listPrice?: number;
  stock?: number;
  /** Repuesto comprado por fuera: lo que costó cada unidad y la cuenta de donde salió la plata de la compra. */
  unitCost?: number;
  purchaseAccountId?: string;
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
  /** Quién recibe la mitad del mecánico cuando hay mano de obra. Vacío = el mecánico predeterminado. */
  mechanicId: string;
  /** Dónde se vende. En Mercado Libre el marketplace se queda la comisión del pago (único y completo). */
  channel: SaleChannel;
  commission: number;
  lines: DraftLine[];
  payments: DraftPayment[];
  customer: DraftCustomer;
  /** El cliente se fue sin dejar datos: se puede vender sin nombre, teléfono, placa ni modelo (si no queda saldo). */
  noCustomerData: boolean;
}

export const EMPTY_CUSTOMER: DraftCustomer = { customerName: '', customerPhone: '', vehiclePlate: '', vehicleModel: '', notes: '' };
export const EMPTY_DRAFT: Draft = { mechanicId: '', channel: 'SHOP', commission: 0, lines: [], payments: [], customer: EMPTY_CUSTOMER, noCustomerData: false };

/** Lo que dice por defecto una línea de mano de obra (la persona lo puede cambiar). */
export const LABOR_DEFAULT_DESCRIPTION = 'MANO DE OBRA';

let counter = 0;
const nextKey = (): string => `k${(counter += 1)}`;

export interface PartToAdd {
  id: string;
  label: string;
  detail?: string;
  salePrice: number;
  stockOnHand: number;
}

/** Agrega un repuesto (o una unidad más, nunca por encima del stock). Un repuesto sin stock no se agrega. */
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
      detail: part.detail,
      description: '',
      quantity: 1,
      unitPrice: part.salePrice,
      listPrice: part.salePrice,
      stock: part.stockOnHand,
    },
  ];
}

/**
 * Cuántas unidades de un repuesto ya van en la venta y si se puede agregar otra (hay stock y no se han puesto todas). Lo usa el
 * buscador de «Venta actual» para decir «En la venta: 2» o «Ya van todas».
 */
export function inSale(lines: readonly DraftLine[], product: { id: string; stockOnHand: number }): { quantity: number; canAddMore: boolean } {
  const quantity = lines.find((l) => l.productId === product.id)?.quantity ?? 0;
  return { quantity, canAddMore: product.stockOnHand > quantity };
}

/** Los resultados del buscador de la venta: primero los que se pueden vender (en su orden), al final los agotados. */
export const sellableFirst = <T extends { inStock: boolean }>(items: readonly T[]): T[] => [
  ...items.filter((i) => i.inStock),
  ...items.filter((i) => !i.inStock),
];

/**
 * Una línea vacía de repuesto de segunda, de mano de obra o de repuesto comprado por fuera para que la persona la llene.
 * `purchaseAccountId`: la cuenta con la que arranca un repuesto por fuera (el efectivo; la persona la puede cambiar).
 */
export function addManual(lines: readonly DraftLine[], type: Exclude<SaleLineType, 'PRODUCT'>, purchaseAccountId = ''): DraftLine[] {
  const outside = type === 'OUTSIDE_PART' ? { unitCost: 0, purchaseAccountId } : {};
  const description = type === 'LABOR' ? LABOR_DEFAULT_DESCRIPTION : '';
  return [...lines, { key: nextKey(), type, label: '', description, quantity: 1, unitPrice: 0, ...outside }];
}

export type LinePatch = Partial<Pick<DraftLine, 'description' | 'quantity' | 'unitPrice' | 'unitCost' | 'purchaseAccountId'>>;

export function updateLine(lines: readonly DraftLine[], key: string, patch: LinePatch): DraftLine[] {
  return lines.map((l) => (l.key === key ? { ...l, ...patch } : l));
}

/** Cantidad × precio (la mano de obra cuenta como una). */
export const lineTotalOf = (line: DraftLine): number => lineTotal(line);

export const removeLine = (lines: readonly DraftLine[], key: string): DraftLine[] => lines.filter((l) => l.key !== key);

/** Agrega un pago por lo que falta (o por el valor indicado), o lo suma al pago de la misma cuenta. */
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
  // Mercado Libre paga toda la venta por la única cuenta elegida.
  const paid = draft.channel === 'MERCADO_LIBRE' ? (draft.payments.length > 0 ? totals.total : 0) : draft.payments.reduce((sum, p) => sum + p.amount, 0);
  return { ...totals, paid, balance: totals.total - paid };
}

/** El cuerpo que espera la API (la API lo vuelve a validar: la web solo ayuda a corregir errores antes). */
export function toSaleInput(draft: Draft): Record<string, unknown> {
  return {
    lines: draft.lines.map((l) =>
      l.type === 'PRODUCT'
        ? { type: l.type, productId: l.productId, quantity: l.quantity, unitPrice: l.unitPrice }
        : l.type === 'USED_PART'
          ? { type: l.type, description: l.description, quantity: l.quantity, unitPrice: l.unitPrice }
          : l.type === 'OUTSIDE_PART'
            ? {
                type: l.type,
                description: l.description,
                quantity: l.quantity,
                unitCost: l.unitCost ?? 0,
                unitPrice: l.unitPrice,
                purchaseAccountId: l.purchaseAccountId ?? '',
              }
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
    noCustomerData: draft.noCustomerData,
  };
}

/** Un vendedor no puede vender un repuesto por fuera por debajo de lo que costó (la API también lo exige; el administrador sí puede). */
export const outsideBelowCost = (lines: readonly DraftLine[]): boolean =>
  lines.some((l) => l.type === 'OUTSIDE_PART' && l.unitCost !== undefined && l.unitCost > 0 && l.unitPrice > 0 && l.unitPrice < l.unitCost);

/** Mensajes por campo («customerName», «payments», «lines»…) con las mismas reglas de la API. Vacío = lista para guardar. */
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

/** Mercado Libre se paga completo por una sola cuenta: esto reemplaza los pagos que hubiera. */
export function payAllWith(payments: readonly DraftPayment[], accountId: string, total: number): DraftPayment[] {
  return total > 0 ? [{ key: payments[0]?.key ?? nextKey(), accountId, amount: total }] : [];
}

/** La utilidad real estimada de la venta: lo que ganan los repuestos (preguntado al servidor por línea), los repuestos de segunda y la mitad de la mano de obra del taller, menos la comisión. */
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
  const outsideParts = draft.lines.filter((l) => l.type === 'OUTSIDE_PART').reduce((sum, l) => sum + (l.unitPrice - (l.unitCost ?? 0)) * l.quantity, 0);
  // La misma fórmula que la utilidad real de la venta y el cierre de mes (packages/shared, saleProfit).
  return saleProfit({
    productsProfit: parts,
    usedParts,
    outsideParts,
    laborShop: totals.shopLaborTotal,
    commission: draft.channel === 'MERCADO_LIBRE' ? draft.commission : 0,
  }).real;
}
