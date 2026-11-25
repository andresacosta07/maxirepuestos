import type { Prisma } from '@prisma/client';
import { OPEN_ORDER_STATUSES, type OrderStatus } from '@maxi/shared';

type Tx = Prisma.TransactionClient;

export interface ReceiptMatch {
  orderId: string;
  orderNumber: number;
  quantity: number;
  orderStatus: OrderStatus;
}

/**
 * Goods came in (an IN movement): assign them to the open purchase orders of the product, oldest first,
 * and update each order's status (PARTIAL or RECEIVED). Must run inside the movement's transaction.
 * If `onlyOrderId` is given (receiving from the order screen), only that order is touched.
 * Units beyond what was ordered are simply extra stock (nothing is assigned to them).
 */
export async function applyReceipt(tx: Tx, productId: string, quantity: number, onlyOrderId?: string): Promise<ReceiptMatch[]> {
  const lines = await tx.purchaseOrderLine.findMany({
    where: {
      productId,
      // From the order screen the order was already checked as open; its status may flip to RECEIVED while the lines
      // of the same reception are being processed, and the rest of them must still be assigned.
      order: onlyOrderId ? { id: onlyOrderId } : { status: { in: [...OPEN_ORDER_STATUSES] } },
    },
    orderBy: { order: { createdAt: 'asc' } },
    select: { id: true, quantityOrdered: true, quantityReceived: true, isClosed: true, order: { select: { id: true, number: true } } },
  });

  let remaining = quantity;
  const touched = new Map<string, { number: number; quantity: number }>();

  for (const line of lines) {
    if (remaining <= 0) break;
    const pending = line.isClosed ? 0 : line.quantityOrdered - line.quantityReceived;
    if (pending <= 0) continue;
    const take = Math.min(pending, remaining);
    await tx.purchaseOrderLine.update({ where: { id: line.id }, data: { quantityReceived: { increment: take } } });
    remaining -= take;
    const previous = touched.get(line.order.id);
    touched.set(line.order.id, { number: line.order.number, quantity: (previous?.quantity ?? 0) + take });
  }

  const matches: ReceiptMatch[] = [];
  for (const [orderId, info] of touched) {
    const orderStatus = await refreshOrderStatus(tx, orderId);
    matches.push({ orderId, orderNumber: info.number, quantity: info.quantity, orderStatus });
  }
  return matches;
}

/**
 * Recomputes ORDERED / PARTIAL / RECEIVED from the lines. A line the supplier closed (it will not send the rest) counts as done;
 * if every line was closed and nothing ever arrived, the order is CANCELLED.
 */
export async function refreshOrderStatus(tx: Tx, orderId: string): Promise<OrderStatus> {
  const lines = await tx.purchaseOrderLine.findMany({ where: { orderId }, select: { quantityOrdered: true, quantityReceived: true, isClosed: true } });
  const complete = lines.every((l) => l.isClosed || l.quantityReceived >= l.quantityOrdered);
  const anyReceived = lines.some((l) => l.quantityReceived > 0);
  const status: OrderStatus = complete ? (anyReceived ? 'RECEIVED' : 'CANCELLED') : anyReceived ? 'PARTIAL' : 'ORDERED';
  await tx.purchaseOrder.update({
    where: { id: orderId },
    data: { status, receivedAt: status === 'RECEIVED' ? new Date() : null, cancelledAt: status === 'CANCELLED' ? new Date() : null },
  });
  return status;
}
