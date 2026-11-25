import type { Prisma } from '@prisma/client';

/** What a person needs to recognise a product in a list of price changes (not just its SKU). */
export const LABEL_SELECT = {
  sku: true,
  manufacturerRef: true,
  applicationText: true,
  brand: { select: { name: true } },
  category: { select: { name: true } },
  supplier: { select: { name: true } },
} satisfies Prisma.ProductSelect;

export type LabelRow = Prisma.ProductGetPayload<{ select: typeof LABEL_SELECT }>;

export interface ProductLabel {
  sku: string;
  brand: string;
  ref: string;
  application: string;
  category: string;
  supplier: string | null;
}

export function productLabel(row: LabelRow): ProductLabel {
  return {
    sku: row.sku,
    brand: row.brand.name,
    ref: row.manufacturerRef,
    application: row.applicationText,
    category: row.category.name,
    supplier: row.supplier?.name ?? null,
  };
}
