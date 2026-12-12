import type { Prisma } from '@prisma/client';
import { formatOrderCode } from '@maxi/shared';
import type { ReceiptMatch } from './receipt';

type Tx = Prisma.TransactionClient;

/** Marks a bill that the system made from a reception: its value is an estimate until the owner types the real invoice. */
export const ESTIMATED_SUFFIX = '(VALOR ESTIMADO)';

/** Once the bill is paid with its real value it is no longer an estimate. */
export const withoutEstimateMark = (description: string): string =>
  description.endsWith(ESTIMATED_SUFFIX) ? description.slice(0, -ESTIMATED_SUFFIX.length).trim() : description;

/**
 * Goods arrived against purchase orders: the shop now owes the supplier. A supplier invoice (a bill to pay) is made automatically
 * for each order, with the value of what arrived at the cost it ARRIVED with (VAT included). Later receptions of the same order add
 * to it while it is still unpaid. A bill the owner already made by hand for that order is left alone (nothing is doubled).
 * Runs inside the movement's transaction. (Manual IN movements; the order screen adds the exact invoice total itself.)
 */
export async function recordReceiptDebt(tx: Tx, unitCostWithIva: number | null, userId: string, matches: readonly ReceiptMatch[]): Promise<void> {
  // El costo con IVA con el que llegó la mercancía (su lote), no el precio actual del producto.
  const unitCost = unitCostWithIva ?? 0;
  if (unitCost <= 0) return; // a product without a cost cannot be valued
  for (const match of matches) {
    await addToOrderBill(tx, { orderId: match.orderId, orderNumber: match.orderNumber, amount: match.quantity * unitCost, userId, whenLocked: 'skip' });
  }
}

/**
 * Suma `amount` a la factura del pedido: a la automática que siga abierta, o crea una («VALOR ESTIMADO») si el pedido no tiene
 * ninguna. Si el dueño ya hizo (o pagó) la factura del pedido: con `skip` no se toca (la mercancía ya está en ella); con
 * `separate` se crea una factura aparte con `separateDescription` (p. ej. el flete de una recepción posterior).
 * Devuelve la factura que quedó con el valor (null si no se tocó ninguna).
 */
export async function addToOrderBill(
  tx: Tx,
  args: { orderId: string; orderNumber: number; amount: number; userId: string; whenLocked: 'skip' | 'separate'; separateDescription?: string },
): Promise<string | null> {
  if (args.amount <= 0) return null;
  const bills = await tx.payable.findMany({
    where: { purchaseOrderId: args.orderId, status: { not: 'VOID' } },
    select: { id: true, status: true, description: true, amount: true },
  });
  const automatic = bills.find((b) => b.status === 'OPEN' && b.description.endsWith(ESTIMATED_SUFFIX));
  if (automatic) {
    await tx.payable.update({ where: { id: automatic.id }, data: { amount: automatic.amount + args.amount } });
    return automatic.id;
  }
  if (bills.length > 0 && args.whenLocked === 'skip') return null;
  const order = await tx.purchaseOrder.findUniqueOrThrow({ where: { id: args.orderId }, select: { supplierId: true } });
  const code = formatOrderCode(args.orderNumber);
  const created = await tx.payable.create({
    select: { id: true },
    data: {
      kind: 'SUPPLIER_INVOICE',
      description: bills.length === 0 ? `PEDIDO ${code} ${ESTIMATED_SUFFIX}` : (args.separateDescription ?? `PEDIDO ${code}`),
      supplierId: order.supplierId,
      purchaseOrderId: args.orderId,
      amount: args.amount,
      status: 'OPEN',
      createdById: args.userId,
    },
  });
  return created.id;
}
