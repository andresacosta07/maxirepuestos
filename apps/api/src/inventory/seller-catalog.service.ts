import { Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { OPEN_ORDER_STATUSES, stockStatus, type SellerProduct, type SellerProductDetail, type SellerProductQuery } from '@maxi/shared';
import { PrismaService } from '../prisma/prisma.service';
import { buildProductWhere, productRefs } from './product-helpers';

/**
 * Columnas que puede leer un vendedor. NUNCA agregar aquí costo, descuento, IVA, utilidad ni margen: las respuestas del
 * vendedor se arman solo con esta lista. El stock mínimo y el objetivo se leen SOLO para calcular el estado.
 */
const SELLER_SELECT = {
  id: true,
  sku: true,
  barcode: true,
  manufacturerRef: true,
  applicationText: true,
  salePrice: true,
  stockOnHand: true,
  stockMin: true,
  targetStock: true,
  category: { select: { id: true, name: true } },
  brand: { select: { id: true, name: true } },
  position: { select: { id: true, name: true } },
  side: { select: { id: true, name: true } },
  locations: { select: { isPrimary: true, location: { select: { id: true, code: true } } } },
  orderLines: {
    where: { order: { status: { in: [...OPEN_ORDER_STATUSES] } } },
    select: { quantityOrdered: true, quantityReceived: true, isClosed: true },
  },
} satisfies Prisma.ProductSelect;

type SellerRow = Prisma.ProductGetPayload<{ select: typeof SELLER_SELECT }>;

/** Unidades que faltan por llegar de pedidos abiertos. */
const unitsOnOrder = (row: SellerRow): number =>
  row.orderLines.reduce((sum, l) => sum + (l.isClosed ? 0 : Math.max(0, l.quantityOrdered - l.quantityReceived)), 0);

/**
 * Lista blanca explícita de lo que el vendedor ve en la lista (sin proveedor: solo aparece en el detalle). El tipo
 * `SellerProduct` de packages/shared es el mismo que usa la web. El estado es solo AGOTADO / STOCK BAJO / DISPONIBLE, para que
 * el vendedor avise al administrador; los números de mínimo y objetivo nunca se envían.
 */
function serializeSellerProduct(row: SellerRow): SellerProduct {
  const status = stockStatus(row.stockOnHand, row.stockMin, row.targetStock);
  return {
    id: row.id,
    sku: row.sku,
    barcode: row.barcode,
    category: row.category,
    brand: row.brand,
    manufacturerRef: row.manufacturerRef,
    applicationText: row.applicationText,
    position: row.position,
    side: row.side,
    locations: row.locations.map((l) => ({ id: l.location.id, code: l.location.code, isPrimary: l.isPrimary })),
    salePrice: row.salePrice,
    stockOnHand: row.stockOnHand,
    inStock: row.stockOnHand > 0,
    stockStatus: status === 'SHORT' ? 'OK' : status,
    onOrder: unitsOnOrder(row),
  };
}

const activeNamed = { where: { isActive: true }, orderBy: { name: 'asc' as const }, select: { id: true, name: true } };

@Injectable()
export class SellerCatalogService {
  constructor(private readonly prisma: PrismaService) {}

  async list(query: SellerProductQuery) {
    const where = this.where(query);
    const primary: Prisma.ProductOrderByWithRelationInput =
      query.sort === 'category' ? { category: { name: query.dir } } : query.sort === 'brand' ? { brand: { name: query.dir } } : { [query.sort]: query.dir };
    const [rows, total] = await Promise.all([
      this.prisma.product.findMany({
        where,
        orderBy: [primary, { sku: 'asc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select: SELLER_SELECT,
      }),
      this.prisma.product.count({ where }),
    ]);
    return { items: rows.map(serializeSellerProduct), total, page: query.page, pageSize: query.pageSize };
  }

  /** El detalle agrega el NOMBRE del proveedor (nada de precios ni descuentos). */
  async detail(id: string): Promise<SellerProductDetail> {
    const row = await this.prisma.product.findFirst({
      where: { id, isActive: true },
      select: { ...SELLER_SELECT, supplier: { select: { id: true, name: true } } },
    });
    if (!row) throw new NotFoundException('Producto no encontrado');
    return { ...serializeSellerProduct(row), supplier: row.supplier };
  }

  /** Listas para los filtros. */
  async filters() {
    const [categories, brands, positions, sides] = await Promise.all([
      this.prisma.category.findMany(activeNamed),
      this.prisma.brand.findMany(activeNamed),
      this.prisma.position.findMany(activeNamed),
      this.prisma.side.findMany(activeNamed),
    ]);
    return { categories, brands, positions, sides };
  }

  /** El mismo motor de filtros del inventario (parametrizado), limitado a lo que el vendedor puede filtrar. */
  private where(query: SellerProductQuery): Prisma.ProductWhereInput {
    const base = buildProductWhere(
      {
        q: query.q,
        categoryId: query.categoryId,
        brandId: query.brandId,
        stockStatus: query.status === 'ON_ORDER' ? undefined : query.status,
        onOrder: query.status === 'ON_ORDER' ? true : undefined,
      },
      productRefs(this.prisma),
    );
    const extra: Prisma.ProductWhereInput[] = [];
    if (query.positionId) extra.push({ positionId: query.positionId });
    if (query.sideId) extra.push({ sideId: query.sideId });
    if (query.inStock === true) extra.push({ stockOnHand: { gt: 0 } });
    return { AND: [base, ...extra] };
  }
}
