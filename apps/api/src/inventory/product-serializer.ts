import type { Prisma } from '@prisma/client';
import { OPEN_ORDER_STATUSES, linePending, needsRestock, shortfall, stockStatus, type MovementEntry, type MovementType, type Product } from '@maxi/shared';

/** Columnas que leen las pantallas de producto. Las respuestas se arman de aquí con una lista blanca explícita. */
export const PRODUCT_SELECT = {
  id: true,
  sku: true,
  barcode: true,
  categoryId: true,
  brandId: true,
  supplierId: true,
  manufacturerRef: true,
  applicationText: true,
  positionId: true,
  sideId: true,
  costGross: true,
  marginPct: true,
  costNet: true,
  costWithIva: true,
  salePrice: true,
  profitAmount: true,
  profitPct: true,
  stockOnHand: true,
  stockMin: true,
  targetStock: true,
  isActive: true,
  fiscalBook: true,
  createdAt: true,
  updatedAt: true,
  category: { select: { id: true, name: true, skuPrefix: true, requiresPosition: true, requiresSide: true } },
  brand: { select: { id: true, name: true } },
  supplier: { select: { id: true, name: true } },
  position: { select: { id: true, name: true } },
  side: { select: { id: true, name: true } },
  locations: { select: { isPrimary: true, location: { select: { id: true, code: true } } } },
  // Pedidos abiertos (mercancía que no ha llegado completa): el producto se muestra como «Pedido realizado».
  orderLines: {
    where: { order: { status: { in: [...OPEN_ORDER_STATUSES] } } },
    select: { quantityOrdered: true, quantityReceived: true, isClosed: true, order: { select: { id: true, number: true } } },
  },
} satisfies Prisma.ProductSelect;

export type ProductRow = Prisma.ProductGetPayload<{ select: typeof PRODUCT_SELECT }>;

/** Unidades que faltan por llegar de pedidos abiertos, y de qué pedidos son. */
export function pendingOrders(row: ProductRow) {
  const orders = row.orderLines
    // Una línea que el proveedor no completará ya no tiene nada pendiente.
    .map((l) => ({ orderId: l.order.id, number: l.order.number, pending: linePending(l) }))
    .filter((o) => o.pending > 0);
  return { onOrder: orders.reduce((sum, o) => sum + o.pending, 0), orders };
}

/** El producto para el ADMINISTRADOR (con costos). El tipo `Product` de packages/shared es el mismo que usa la web. */
export function serializeProduct(row: ProductRow): Product {
  const { onOrder, orders } = pendingOrders(row);
  const status = stockStatus(row.stockOnHand, row.stockMin, row.targetStock);
  return {
    id: row.id,
    sku: row.sku,
    barcode: row.barcode,
    category: row.category,
    brand: row.brand,
    supplier: row.supplier,
    manufacturerRef: row.manufacturerRef,
    applicationText: row.applicationText,
    position: row.position,
    side: row.side,
    locations: row.locations.map((l) => ({ id: l.location.id, code: l.location.code, isPrimary: l.isPrimary })),
    costGross: row.costGross,
    costNet: row.costNet,
    costWithIva: row.costWithIva,
    salePrice: row.salePrice,
    profitAmount: row.profitAmount,
    profitPct: row.profitPct,
    // La utilidad PROPIA del producto; null = sigue la de su categoría o la general.
    ownMarginPct: row.marginPct,
    stockOnHand: row.stockOnHand,
    stockMin: row.stockMin,
    targetStock: row.targetStock,
    stockStatus: status,
    shortfall: shortfall(row.stockOnHand, row.targetStock),
    // La alerta de reabastecimiento: la misma regla de shared (agotado o por debajo del mínimo).
    lowStock: needsRestock(status),
    // Unidades que faltan por llegar de pedidos abiertos (0 = sin pedido).
    onOrder,
    openOrders: orders.map((o) => ({ id: o.orderId, number: o.number, pending: o.pending })),
    isActive: row.isActive,
    fiscalBook: row.fiscalBook,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function serializeMovement(row: {
  id: string;
  productId: string;
  type: string;
  quantity: number;
  signedDelta: number;
  stockBefore: number;
  stockAfter: number;
  reason: string;
  referenceType: string | null;
  referenceId: string | null;
  createdAt: Date;
  product?: {
    sku: string;
    manufacturerRef: string;
    applicationText?: string;
    brand: { name: string };
    category?: { name: string };
    position?: { name: string } | null;
    side?: { name: string } | null;
  };
  user: { name: string };
}): MovementEntry {
  return {
    id: row.id,
    productId: row.productId,
    sku: row.product?.sku ?? null,
    brand: row.product?.brand.name ?? null,
    ref: row.product?.manufacturerRef ?? null,
    category: row.product?.category?.name ?? null,
    application: row.product?.applicationText ?? null,
    position: row.product?.position?.name ?? null,
    side: row.product?.side?.name ?? null,
    type: row.type as MovementType,
    quantity: row.quantity,
    signedDelta: row.signedDelta,
    stockBefore: row.stockBefore,
    stockAfter: row.stockAfter,
    reason: row.reason,
    referenceType: row.referenceType,
    referenceId: row.referenceId,
    user: row.user.name,
    createdAt: row.createdAt.toISOString(),
  };
}
