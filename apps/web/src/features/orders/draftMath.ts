/** Cuentas puras del borrador de un pedido (con pruebas en draftMath.test.ts). */

export interface DraftLine {
  productId: string;
  sku: string;
  brand: string;
  ref: string;
  category: string;
  application: string;
  quantity: number;
  /** Costo con IVA del producto: con él se estima la factura de un pedido de contado. null = sin costo. */
  unitCost: number | null;
}

/** El valor estimado de la factura: cantidad × costo con IVA de cada producto (los que no tienen costo no suman). */
export const estimatedInvoice = (lines: ReadonlyArray<Pick<DraftLine, 'quantity' | 'unitCost'>>): number =>
  lines.reduce((sum, l) => sum + (Number.isInteger(l.quantity) && l.quantity > 0 ? l.quantity * (l.unitCost ?? 0) : 0), 0);

/** La cuenta con la que se paga por defecto (decisión del usuario 2026-12-09): el efectivo; si no está, la primera. */
export const defaultPayAccount = (accounts: ReadonlyArray<{ id: string; kind: string }>): string =>
  (accounts.find((a) => a.kind === 'CASH') ?? accounts[0])?.id ?? '';
