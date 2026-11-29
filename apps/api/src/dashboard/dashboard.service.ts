import { Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  OPEN_ORDER_STATUSES,
  bogotaDay,
  categorySales,
  daysBetween,
  granularityFor,
  inventoryValue,
  previousRange,
  productSales,
  rotation,
  salesKpis,
  salesSeries,
  type Dashboard,
  type DashboardProduct,
  type DashboardQuery,
  type DashboardTopProduct,
  type DashSale,
  type ProductSales,
} from '@maxi/shared';
import { endOfDay, startOfDay } from '../cash/cash-ledger';
import { PrismaService } from '../prisma/prisma.service';

/** Cuántos repuestos se muestran en cada lista del tablero. */
const TOP_PRODUCTS = 10;
const RESTOCK_ITEMS = 20;
const IDLE_ITEMS = 10;

/** Lo que el tablero lee de cada producto (solo lectura; la respuesta se arma con lista blanca en `toProduct`). */
const PRODUCT_SELECT = {
  id: true,
  sku: true,
  manufacturerRef: true,
  applicationText: true,
  isActive: true,
  stockOnHand: true,
  costGross: true,
  costWithIva: true,
  salePrice: true,
  categoryId: true,
  category: { select: { name: true } },
  brand: { select: { name: true } },
  position: { select: { name: true } },
  side: { select: { name: true } },
  supplier: { select: { name: true } },
  orderLines: {
    where: { order: { status: { in: [...OPEN_ORDER_STATUSES] } } },
    select: { quantityOrdered: true, quantityReceived: true, isClosed: true },
  },
} satisfies Prisma.ProductSelect;

type ProductRow = Prisma.ProductGetPayload<{ select: typeof PRODUCT_SELECT }>;

const toProduct = (p: ProductRow): DashboardProduct => ({
  id: p.id,
  sku: p.sku,
  brand: p.brand.name,
  ref: p.manufacturerRef,
  application: p.applicationText,
  category: p.category.name,
  position: p.position?.name ?? null,
  side: p.side?.name ?? null,
  supplier: p.supplier?.name ?? null,
  isActive: p.isActive,
});

/** Unidades que faltan por llegar de pedidos abiertos (una línea cerrada ya no espera nada). */
const onOrderOf = (p: ProductRow): number => p.orderLines.reduce((sum, l) => sum + (l.isClosed ? 0 : Math.max(0, l.quantityOrdered - l.quantityReceived)), 0);

/**
 * TABLERO (solo administrador): valor de la mercancía, ventas del período contra el anterior, ventas por categoría con su
 * repuesto estrella, los más vendidos, qué pedir según lo que se vende y la mercancía quieta. Solo lee: no cambia nada.
 * Los cálculos viven en packages/shared/dashboard (con pruebas); aquí solo se arman los datos.
 */
@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async build(query: DashboardQuery): Promise<Dashboard> {
    const today = bogotaDay(new Date());
    if (query.to > today) throw new UnprocessableEntityException('La fecha «hasta» no puede ser futura');
    const categoryId = query.categoryId ?? null;
    const category = categoryId ? await this.prisma.category.findUnique({ where: { id: categoryId }, select: { id: true, name: true } }) : null;
    if (categoryId && !category) throw new NotFoundException('Categoría no encontrada');

    const days = daysBetween(query.from, query.to).length;
    const previous = previousRange(query.from, query.to);
    const [products, currentSales, previousSales] = await Promise.all([
      this.prisma.product.findMany({ where: categoryId ? { categoryId } : {}, select: PRODUCT_SELECT }),
      this.salesBetween(query.from, query.to),
      this.salesBetween(previous.from, previous.to),
    ]);
    const stockAt = await this.stockAt(query.to, today, products, categoryId);
    const byId = new Map(products.map((p) => [p.id, p]));
    const sold = productSales(currentSales, categoryId);

    return {
      range: { from: query.from, to: query.to, days, previousFrom: previous.from, previousTo: previous.to, granularity: granularityFor(days) },
      category,
      inventory: {
        asOf: query.to,
        ...inventoryValue(
          products.map((p) => ({
            categoryId: p.categoryId,
            categoryName: p.category.name,
            units: stockAt.get(p.id) ?? 0,
            costGross: p.costGross,
            costWithIva: p.costWithIva,
            salePrice: p.salePrice,
          })),
        ),
      },
      sales: {
        current: salesKpis(currentSales, categoryId),
        previous: salesKpis(previousSales, categoryId),
        series: salesSeries(currentSales, query.from, query.to, granularityFor(days), categoryId),
        byCategory: this.byCategory(sold, byId),
      },
      topProducts: this.withRotation(sold.slice(0, TOP_PRODUCTS), byId, days, query.coverDays),
      restock: this.restock(sold, byId, days, query.coverDays),
      idle: this.idle(products, stockAt, new Set(sold.map((s) => s.productId))),
    };
  }

  /** Las ventas NO anuladas entre dos días de Bogotá, con la categoría actual de cada repuesto vendido. */
  private async salesBetween(from: string, to: string): Promise<DashSale[]> {
    const rows = await this.prisma.sale.findMany({
      where: { status: { not: 'VOID' }, createdAt: { gte: startOfDay(from), lte: endOfDay(to) } },
      select: {
        createdAt: true,
        total: true,
        paidTotal: true,
        laborTotal: true,
        mechanicTotal: true,
        commission: true,
        lines: {
          select: { type: true, productId: true, quantity: true, unitPrice: true, lineTotal: true, unitCost: true, product: { select: { categoryId: true } } },
        },
      },
    });
    return rows.map((s) => ({
      day: bogotaDay(s.createdAt),
      total: s.total,
      paidTotal: s.paidTotal,
      laborTotal: s.laborTotal,
      mechanicTotal: s.mechanicTotal,
      commission: s.commission,
      lines: s.lines.map(({ product, ...line }) => ({ ...line, categoryId: product?.categoryId ?? null })),
    }));
  }

  /**
   * Las unidades de cada producto al final del día `day`: hoy es su stock; un día pasado sale de su kardex (la suma de sus
   * movimientos hasta ese día), que es la única fuente del stock.
   */
  private async stockAt(day: string, today: string, products: readonly ProductRow[], categoryId: string | null): Promise<Map<string, number>> {
    if (day >= today) return new Map(products.map((p) => [p.id, p.stockOnHand]));
    const sums = await this.prisma.stockMovement.groupBy({
      by: ['productId'],
      where: { createdAt: { lte: endOfDay(day) }, ...(categoryId && { product: { categoryId } }) },
      _sum: { signedDelta: true },
    });
    return new Map(sums.map((s) => [s.productId, s._sum.signedDelta ?? 0]));
  }

  private byCategory(sold: readonly ProductSales[], byId: Map<string, ProductRow>): Dashboard['sales']['byCategory'] {
    return categorySales(sold).flatMap((c) => {
      const top = byId.get(c.topProductId);
      if (!top) return [];
      return [
        {
          category: { id: c.categoryId, name: top.category.name },
          units: c.units,
          revenue: c.revenue,
          profit: c.profit,
          top: { product: toProduct(top), units: c.topUnits },
        },
      ];
    });
  }

  /** Los vendidos con su stock de HOY, lo que viene en camino y para cuántos días alcanza. */
  private withRotation(
    sold: readonly ProductSales[],
    byId: Map<string, ProductRow>,
    days: number,
    coverDays: number,
  ): Array<DashboardTopProduct & { suggested: number }> {
    return sold.flatMap((s) => {
      const p = byId.get(s.productId);
      if (!p) return [];
      const onOrder = onOrderOf(p);
      const r = rotation({ unitsSold: s.units, days, stock: p.stockOnHand, onOrder, coverDays });
      return [
        {
          product: toProduct(p),
          units: s.units,
          revenue: s.revenue,
          profit: s.profit,
          stock: p.stockOnHand,
          onOrder,
          perDay: r.perDay,
          coverageDays: r.coverageDays,
          suggested: r.suggested,
        },
      ];
    });
  }

  /** Lo que conviene pedir (productos activos que se venden y no alcanzan): primero los que se acaban antes. */
  private restock(sold: readonly ProductSales[], byId: Map<string, ProductRow>, days: number, coverDays: number): Dashboard['restock'] {
    const items = this.withRotation(sold, byId, days, coverDays)
      .filter((i) => i.product.isActive && i.suggested > 0)
      .sort((a, b) => (a.coverageDays ?? 0) - (b.coverageDays ?? 0) || b.suggested - a.suggested);
    return { coverDays, total: items.length, items: items.slice(0, RESTOCK_ITEMS) };
  }

  /** Repuestos con unidades en la fecha consultada que no se vendieron en el período: la plata quieta (a costo con IVA). */
  private idle(products: readonly ProductRow[], stockAt: Map<string, number>, soldIds: Set<string>): Dashboard['idle'] {
    const items = products
      .map((p) => {
        const stock = stockAt.get(p.id) ?? 0;
        return { product: toProduct(p), stock, capital: stock * (p.costWithIva ?? 0) };
      })
      .filter((i) => i.stock > 0 && !soldIds.has(i.product.id))
      .sort((a, b) => b.capital - a.capital);
    return {
      count: items.length,
      units: items.reduce((sum, i) => sum + i.stock, 0),
      capital: items.reduce((sum, i) => sum + i.capital, 0),
      items: items.slice(0, IDLE_ITEMS),
    };
  }
}
