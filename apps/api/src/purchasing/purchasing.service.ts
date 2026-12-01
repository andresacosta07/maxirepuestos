import { Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  OPEN_ORDER_STATUSES,
  ORDER_STATUS_LABELS,
  formatOrderCode,
  lastConsumption,
  recentDemandSince,
  stockStatus,
  suggestedOrderQuantity,
  type OrderDetail,
  type OrderLine,
  type OrderListQuery,
  type OrderStatus,
  type OrderSummary,
  type Page,
  type PurchaseOrderCreateInput,
  type PurchaseOrderReceiveInput,
  type Suggestion,
  type Suggestions,
  type SuggestionsQuery,
} from '@maxi/shared';
import { ActorService } from '../auth/actor.service';
import { AuditService } from '../audit/audit.service';
import { guarded } from '../common/prisma-errors';
import { productRefs } from '../inventory/product-helpers';
import { PRODUCT_SELECT, serializeProduct, type ProductRow } from '../inventory/product-serializer';
import { StockService } from '../inventory/stock.service';
import { PrismaService } from '../prisma/prisma.service';
import { buildOrderXlsx, orderFilename } from './order-xlsx';
import { refreshOrderStatus } from './receipt';
import { receiveGoods } from './receive-goods';

type Tx = Prisma.TransactionClient;

const ORDER_SELECT = {
  id: true,
  number: true,
  status: true,
  notes: true,
  createdAt: true,
  receivedAt: true,
  cancelledAt: true,
  supplier: { select: { id: true, name: true, email: true, phone: true, contactName: true } },
  user: { select: { name: true } },
  lines: {
    orderBy: { product: { manufacturerRef: 'asc' } },
    select: {
      id: true,
      quantityOrdered: true,
      quantityReceived: true,
      isClosed: true,
      unitCost: true,
      product: {
        select: {
          id: true,
          sku: true,
          manufacturerRef: true,
          applicationText: true,
          stockOnHand: true,
          stockMin: true,
          targetStock: true,
          brand: { select: { name: true } },
          category: { select: { name: true } },
          position: { select: { name: true } },
          side: { select: { name: true } },
        },
      },
    },
  },
} satisfies Prisma.PurchaseOrderSelect;

type OrderRow = Prisma.PurchaseOrderGetPayload<{ select: typeof ORDER_SELECT }>;

function serializeOrder(row: OrderRow): OrderDetail {
  const lines = row.lines.map((l): OrderLine => {
    const p = l.product;
    return {
      id: l.id,
      productId: p.id,
      sku: p.sku,
      brand: p.brand.name,
      ref: p.manufacturerRef,
      application: p.applicationText,
      category: p.category.name,
      position: p.position?.name ?? null,
      side: p.side?.name ?? null,
      quantityOrdered: l.quantityOrdered,
      quantityReceived: l.quantityReceived,
      pending: l.isClosed ? 0 : Math.max(l.quantityOrdered - l.quantityReceived, 0),
      isClosed: l.isClosed,
      unitCost: l.unitCost,
      stockOnHand: p.stockOnHand,
      stockMin: p.stockMin,
      targetStock: p.targetStock,
      stockStatus: stockStatus(p.stockOnHand, p.stockMin, p.targetStock),
    };
  });
  return {
    id: row.id,
    number: row.number,
    code: formatOrderCode(row.number),
    status: row.status as OrderStatus,
    notes: row.notes,
    supplier: row.supplier,
    createdBy: row.user.name,
    createdAt: row.createdAt.toISOString(),
    receivedAt: row.receivedAt?.toISOString() ?? null,
    cancelledAt: row.cancelledAt?.toISOString() ?? null,
    lines,
    totals: {
      units: lines.reduce((s, l) => s + l.quantityOrdered, 0),
      received: lines.reduce((s, l) => s + l.quantityReceived, 0),
      estimatedCost: lines.reduce((s, l) => s + (l.unitCost ?? 0) * l.quantityOrdered, 0),
    },
  };
}

function toSuggestion(row: ProductRow, lastConsumedAt: Date | undefined): Suggestion {
  const p = serializeProduct(row);
  const suggestedQuantity = suggestedOrderQuantity(p.stockOnHand, p.targetStock, p.onOrder);
  return {
    productId: p.id,
    sku: p.sku,
    brand: p.brand.name,
    ref: p.manufacturerRef,
    application: p.applicationText,
    category: p.category.name,
    position: p.position?.name ?? null,
    side: p.side?.name ?? null,
    stockOnHand: p.stockOnHand,
    stockMin: p.stockMin,
    targetStock: p.targetStock,
    stockStatus: p.stockStatus,
    shortfall: p.shortfall,
    onOrder: p.onOrder,
    openOrders: p.openOrders,
    suggestedQuantity,
    covered: suggestedQuantity === 0,
    costGross: p.costGross,
    lastConsumedAt: lastConsumedAt?.toISOString() ?? null,
    recentDemand: lastConsumedAt !== undefined,
  };
}

@Injectable()
export class PurchasingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly actor: ActorService,
    private readonly stock: StockService,
  ) {}

  // ---------- Lo que hay que pedir ----------

  /** Productos agotados o bajo el mínimo (y, si se pide, los que no llegan al objetivo), agrupados por proveedor. */
  async suggestions(query: SuggestionsQuery): Promise<Suggestions> {
    const refs = productRefs(this.prisma);
    const rows = await this.prisma.product.findMany({
      where: {
        isActive: true,
        OR: [
          { stockOnHand: { lte: 0 } },
          { stockOnHand: { lt: refs.stockMin } },
          ...(query.includeShortfall ? [{ stockOnHand: { lt: refs.targetStock } }] : []),
        ],
      },
      select: PRODUCT_SELECT,
      orderBy: [{ brand: { name: 'asc' } }, { manufacturerRef: 'asc' }],
    });
    const lastConsumed = await this.recentConsumption();

    const groups = new Map<string, { supplier: { id: string; name: string } | null; items: Suggestion[] }>();
    for (const row of rows) {
      const key = row.supplier?.id ?? 'none';
      const group = groups.get(key) ?? { supplier: row.supplier, items: [] };
      group.items.push(toSuggestion(row, lastConsumed.get(row.id)));
      groups.set(key, group);
    }

    const ordered = [...groups.values()].sort((a, b) => {
      if (!a.supplier) return 1; // «sin proveedor» al final
      if (!b.supplier) return -1;
      return a.supplier.name.localeCompare(b.supplier.name, 'es');
    });
    return {
      groups: ordered,
      totalProducts: rows.length,
    };
  }

  /**
   * La última venta o salida manual de cada producto en los últimos RECENT_DEMAND_DAYS días (decisión del usuario 2026-12-01):
   * separa en «Por pedir» lo que se acabó por ventas recientes (va marcado) de la mercancía quieta (va sin marcar). Las ventas
   * anuladas no cuentan: esa mercancía volvió al stock.
   */
  private async recentConsumption(): Promise<Map<string, Date>> {
    const since = recentDemandSince(new Date());
    const [movements, voided] = await Promise.all([
      this.prisma.stockMovement.findMany({
        where: { type: 'OUT', createdAt: { gte: since } },
        select: { productId: true, createdAt: true, referenceType: true, referenceId: true },
      }),
      this.prisma.sale.findMany({ where: { status: 'VOID', createdAt: { gte: since } }, select: { id: true } }),
    ]);
    return lastConsumption(movements, new Set(voided.map((v) => v.id)));
  }

  // ---------- Pedidos ----------

  async create(input: PurchaseOrderCreateInput, ip?: string) {
    const userId = await this.actor.getId();
    return guarded(
      () =>
        this.prisma.$transaction(async (tx) => {
          const supplier = await tx.supplier.findUnique({ where: { id: input.supplierId }, select: { isActive: true } });
          if (!supplier?.isActive) throw new UnprocessableEntityException('El proveedor no existe o está inactivo');

          const products = await tx.product.findMany({
            where: { id: { in: input.lines.map((l) => l.productId) }, isActive: true },
            select: { id: true, costGross: true },
          });
          if (products.length !== input.lines.length) throw new UnprocessableEntityException('Algún producto no existe o está inactivo');
          const costById = new Map(products.map((p) => [p.id, p.costGross]));

          const last = await tx.purchaseOrder.aggregate({ _max: { number: true } });
          const order = await tx.purchaseOrder.create({
            data: {
              number: (last._max.number ?? 0) + 1,
              supplierId: input.supplierId,
              status: 'ORDERED',
              notes: input.notes,
              userId,
              lines: {
                create: input.lines.map((l) => ({ productId: l.productId, quantityOrdered: l.quantity, unitCost: costById.get(l.productId) ?? null })),
              },
            },
            select: { id: true, number: true },
          });

          await this.audit.log(
            {
              entity: 'PurchaseOrder',
              entityId: order.id,
              action: 'CREATE',
              userId,
              ip,
              changes: { code: formatOrderCode(order.number), supplierId: input.supplierId, lines: input.lines },
            },
            tx,
          );
          return this.read(tx, order.id);
        }),
      'Se creó otro pedido al mismo tiempo. Intenta de nuevo.',
    );
  }

  async list(query: OrderListQuery): Promise<Page<OrderSummary>> {
    const where: Prisma.PurchaseOrderWhereInput = {
      ...(query.status && { status: query.status }),
      ...(query.open && { status: { in: [...OPEN_ORDER_STATUSES] } }),
      ...(query.supplierId && { supplierId: query.supplierId }),
    };
    const [rows, total] = await Promise.all([
      this.prisma.purchaseOrder.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { number: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select: {
          id: true,
          number: true,
          status: true,
          createdAt: true,
          supplier: { select: { id: true, name: true } },
          lines: { select: { quantityOrdered: true, quantityReceived: true } },
        },
      }),
      this.prisma.purchaseOrder.count({ where }),
    ]);
    return {
      items: rows.map((r) => ({
        id: r.id,
        number: r.number,
        code: formatOrderCode(r.number),
        status: r.status as OrderStatus,
        supplier: r.supplier,
        createdAt: r.createdAt.toISOString(),
        lineCount: r.lines.length,
        unitsOrdered: r.lines.reduce((s, l) => s + l.quantityOrdered, 0),
        unitsReceived: r.lines.reduce((s, l) => s + l.quantityReceived, 0),
      })),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  detail(id: string): Promise<OrderDetail> {
    return this.read(this.prisma, id);
  }

  /** Recibe mercancía desde la pantalla del pedido: un movimiento IN por línea, asignado a ESTE pedido (y su deuda con el proveedor). */
  async receive(id: string, input: PurchaseOrderReceiveInput, ip?: string) {
    const userId = await this.actor.getId();
    return guarded(() =>
      this.prisma.$transaction(async (tx) => {
        const order = await tx.purchaseOrder.findUnique({
          where: { id },
          select: { number: true, status: true, lines: { select: { id: true, productId: true } } },
        });
        if (!order) throw new NotFoundException('Pedido no encontrado');
        const code = formatOrderCode(order.number);
        if (!(OPEN_ORDER_STATUSES as readonly string[]).includes(order.status)) {
          throw new UnprocessableEntityException(`El pedido ${code} ya está "${ORDER_STATUS_LABELS[order.status as OrderStatus]}" y no admite más entradas`);
        }

        for (const item of input.lines) {
          const line = order.lines.find((l) => l.id === item.lineId);
          if (!line) throw new UnprocessableEntityException('Una de las líneas no pertenece a este pedido');
          // Lo que llega va al stock (también lo que pasa de lo pedido: lo de más es solo stock).
          if (item.quantity > 0) {
            await this.stock.applyMovement(tx, {
              productId: line.productId,
              type: 'IN',
              quantity: item.quantity,
              reason: `Recepción pedido ${code}`,
              userId,
              referenceType: 'PURCHASE_ORDER',
              referenceId: id,
            });
            await receiveGoods(tx, { productId: line.productId, quantity: item.quantity, userId, onlyOrderId: id });
          }
          // El proveedor no enviará el resto: esta línea ya no tiene nada pendiente.
          if (item.closeRest) await tx.purchaseOrderLine.update({ where: { id: line.id }, data: { isClosed: true } });
        }
        // Productos que llegaron sin estar en el pedido: entran a él ya recibidos.
        for (const item of input.extraLines) {
          const product = await tx.product.findUnique({ where: { id: item.productId }, select: { isActive: true, costGross: true } });
          if (!product) throw new UnprocessableEntityException('Uno de los productos agregados no existe');
          if (!product.isActive) throw new UnprocessableEntityException('Uno de los productos agregados está desactivado');
          if (order.lines.some((l) => l.productId === item.productId))
            throw new UnprocessableEntityException('Ese producto ya está en el pedido: escribe lo que llegó en su fila');
          await tx.purchaseOrderLine.create({
            data: { orderId: id, productId: item.productId, quantityOrdered: item.quantity, quantityReceived: 0, unitCost: product.costGross },
          });
          await this.stock.applyMovement(tx, {
            productId: item.productId,
            type: 'IN',
            quantity: item.quantity,
            reason: `Recepción pedido ${code} (producto agregado)`,
            userId,
            referenceType: 'PURCHASE_ORDER',
            referenceId: id,
          });
          await receiveGoods(tx, { productId: item.productId, quantity: item.quantity, userId, onlyOrderId: id });
        }
        await refreshOrderStatus(tx, id);

        await this.audit.log(
          { entity: 'PurchaseOrder', entityId: id, action: 'RECEIVE', userId, ip, changes: { lines: input.lines, extraLines: input.extraLines } },
          tx,
        );
        return this.read(tx, id);
      }),
    );
  }

  /** Cancela lo que no ha llegado. Lo ya recibido se queda en el stock. */
  async cancel(id: string, ip?: string) {
    const userId = await this.actor.getId();
    return guarded(() =>
      this.prisma.$transaction(async (tx) => {
        const order = await tx.purchaseOrder.findUnique({ where: { id }, select: { number: true, status: true } });
        if (!order) throw new NotFoundException('Pedido no encontrado');
        if (!(OPEN_ORDER_STATUSES as readonly string[]).includes(order.status)) {
          throw new UnprocessableEntityException(`El pedido ${formatOrderCode(order.number)} ya está "${ORDER_STATUS_LABELS[order.status as OrderStatus]}"`);
        }
        await tx.purchaseOrder.update({ where: { id }, data: { status: 'CANCELLED', cancelledAt: new Date() } });
        await this.audit.log({ entity: 'PurchaseOrder', entityId: id, action: 'CANCEL', userId, ip, changes: { code: formatOrderCode(order.number) } }, tx);
        return this.read(tx, id);
      }),
    );
  }

  /** El Excel para enviar al proveedor (siempre con el estado actual del pedido y de cada producto). */
  async workbook(id: string): Promise<{ file: Buffer; filename: string }> {
    const order = await this.read(this.prisma, id);
    const file = await buildOrderXlsx({
      code: order.code,
      status: order.status,
      supplierName: order.supplier.name,
      createdAt: new Date(order.createdAt),
      notes: order.notes,
      lines: order.lines.map((l) => ({
        sku: l.sku,
        brand: l.brand,
        ref: l.ref,
        application: l.application,
        category: l.category,
        quantityOrdered: l.quantityOrdered,
        quantityReceived: l.quantityReceived,
        unitCost: l.unitCost,
        stockOnHand: l.stockOnHand,
        targetStock: l.targetStock,
        stockStatus: l.stockStatus,
      })),
    });
    return { file, filename: orderFilename(order.code, order.supplier.name) };
  }

  private async read(db: Tx | PrismaService, id: string): Promise<OrderDetail> {
    const row = await db.purchaseOrder.findUnique({ where: { id }, select: ORDER_SELECT });
    if (!row) throw new NotFoundException('Pedido no encontrado');
    return serializeOrder(row);
  }
}
