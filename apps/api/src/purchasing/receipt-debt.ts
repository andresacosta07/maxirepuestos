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
 * for each order, with the value of what arrived at the product's cost (VAT included). It is an ESTIMATE: the owner confirms the
 * real invoice value by editing the bill. Later receptions of the same order add to it while it is still unpaid.
 * A bill the owner already made by hand for that order is left alone (nothing is doubled). Runs inside the movement's transaction.
 */
export async function recordReceiptDebt(tx: Tx, productId: string, userId: string, matches: readonly ReceiptMatch[]): Promise<void> {
  if (matches.length === 0) return;
  const product = await tx.product.findUnique({ where: { id: productId }, select: { costWithIva: true } });
  const unitCost = product?.costWithIva ?? 0;
  if (unitCost <= 0) return; // a product without a cost cannot be valued

  for (const match of matches) {
    const amount = match.quantity * unitCost;
    const bills = await tx.payable.findMany({
      where: { purchaseOrderId: match.orderId, status: { not: 'VOID' } },
      select: { id: true, status: true, description: true, amount: true },
    });
    const automatic = bills.find((b) => b.status === 'OPEN' && b.description.endsWith(ESTIMATED_SUFFIX));
    if (automatic) {
      await tx.payable.update({ where: { id: automatic.id }, data: { amount: automatic.amount + amount } });
    } else if (bills.length === 0) {
      const order = await tx.purchaseOrder.findUniqueOrThrow({ where: { id: match.orderId }, select: { supplierId: true } });
      await tx.payable.create({
        data: {
          kind: 'SUPPLIER_INVOICE',
          description: `PEDIDO ${formatOrderCode(match.orderNumber)} ${ESTIMATED_SUFFIX}`,
          supplierId: order.supplierId,
          purchaseOrderId: match.orderId,
          amount,
          status: 'OPEN',
          createdById: userId,
        },
      });
    }
  }
}
