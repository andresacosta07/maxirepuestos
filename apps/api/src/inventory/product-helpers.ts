import { UnprocessableEntityException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  OPEN_ORDER_STATUSES,
  PricingError,
  priceProduct,
  searchTerms,
  type PlanProduct,
  type PriceBreakdown,
  type ProductFilter,
  type RuleSet,
} from '@maxi/shared';

/** Column references: Prisma needs them to compare two columns of the same row (e.g. stock <= minimum). */
export interface ProductRefs {
  stockMin: Prisma.FieldRef<'Product', 'Int'>;
  targetStock: Prisma.FieldRef<'Product', 'Int'>;
  lineOrdered: Prisma.FieldRef<'PurchaseOrderLine', 'Int'>;
}

export function productRefs(prisma: {
  product: { fields: Pick<ProductRefs, 'stockMin' | 'targetStock'> };
  purchaseOrderLine: { fields: { quantityOrdered: ProductRefs['lineOrdered'] } };
}): ProductRefs {
  return {
    stockMin: prisma.product.fields.stockMin,
    targetStock: prisma.product.fields.targetStock,
    lineOrdered: prisma.purchaseOrderLine.fields.quantityOrdered,
  };
}

/** An open order line that still has units to arrive. */
const pendingLine = (refs: ProductRefs): Prisma.PurchaseOrderLineWhereInput => ({
  order: { status: { in: [...OPEN_ORDER_STATUSES] } },
  isClosed: false,
  quantityReceived: { lt: refs.lineOrdered },
});

/** Builds the Prisma filter shared by the list, the export and the bulk edits. Everything is parameterized. */
export function buildProductWhere(filter: ProductFilter & { ids?: string[] }, refs: ProductRefs): Prisma.ProductWhereInput {
  const and: Prisma.ProductWhereInput[] = [];

  for (const term of searchTerms(filter.q ?? '')) and.push({ searchText: { contains: term } });
  if (filter.ids) and.push({ id: { in: filter.ids } });
  if (filter.categoryId) and.push({ categoryId: filter.categoryId });
  if (filter.brandId) and.push({ brandId: filter.brandId });
  if (filter.supplierId) and.push({ supplierId: filter.supplierId });
  if (filter.hasSupplier === true) and.push({ supplierId: { not: null } });
  if (filter.hasSupplier === false) and.push({ supplierId: null });
  if (filter.minPrice !== undefined) and.push({ salePrice: { gte: filter.minPrice } });
  if (filter.maxPrice !== undefined) and.push({ salePrice: { lte: filter.maxPrice } });
  if (filter.minStock !== undefined) and.push({ stockOnHand: { gte: filter.minStock } });
  if (filter.maxStock !== undefined) and.push({ stockOnHand: { lte: filter.maxStock } });
  if (filter.lowStock === true) and.push({ OR: [{ stockOnHand: { lte: 0 } }, { stockOnHand: { lt: refs.stockMin } }] });
  if (filter.lowStock === false) and.push({ AND: [{ stockOnHand: { gt: 0 } }, { stockOnHand: { gte: refs.stockMin } }] });
  if (filter.stockStatus) and.push(statusWhere(filter.stockStatus, refs));
  if (filter.onOrder === true) and.push({ orderLines: { some: pendingLine(refs) } });
  if (filter.onOrder === false) and.push({ orderLines: { none: pendingLine(refs) } });
  if (filter.ownPricing === true) and.push({ marginPct: { not: null } });
  if (filter.ownPricing === false) and.push({ marginPct: null });
  if (!filter.includeInactive) and.push({ isActive: true });

  return { AND: and };
}

/** Same rules as stockStatus() in shared, expressed as a database filter. */
function statusWhere(status: NonNullable<ProductFilter['stockStatus']>, refs: ProductRefs): Prisma.ProductWhereInput {
  switch (status) {
    case 'SOLD_OUT':
      return { stockOnHand: { lte: 0 } };
    case 'LOW':
      return { stockOnHand: { gt: 0, lt: refs.stockMin } };
    case 'SHORT':
      return { AND: [{ stockOnHand: { gt: 0 } }, { stockOnHand: { gte: refs.stockMin } }, { stockOnHand: { lt: refs.targetStock } }] };
    case 'OK':
      return { AND: [{ stockOnHand: { gt: 0 } }, { stockOnHand: { gte: refs.stockMin } }, { stockOnHand: { gte: refs.targetStock } }] };
  }
}

/** Prices a product; a pricing problem becomes a 422 with a message the user can act on. */
export function priceOrFail(product: Omit<PlanProduct, 'salePrice'>, rules: RuleSet): PriceBreakdown {
  try {
    return priceProduct({ ...product, salePrice: 0 }, rules).price;
  } catch (error) {
    if (error instanceof PricingError) throw new UnprocessableEntityException(error.message);
    throw error;
  }
}

/** The calculated columns stored on the product. */
export function priceColumns(price: PriceBreakdown) {
  return {
    costNet: price.costNet,
    costWithIva: price.costWithIva,
    salePrice: price.salePrice,
    profitAmount: price.profitAmount,
    profitPct: price.profitPct,
  };
}

/** Before/after of the keys whose value changed, for the audit log. */
export function changedFields(before: Record<string, unknown>, after: Record<string, unknown>) {
  const diff: Record<string, { before: unknown; after: unknown }> = {};
  for (const key of Object.keys(after)) {
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) diff[key] = { before: before[key] ?? null, after: after[key] };
  }
  return diff;
}
