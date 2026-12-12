import { Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  OPEN_ORDER_STATUSES,
  ORDER_STATUS_LABELS,
  formatOrderCode,
  invoiceTotals,
  isPrepaidBill,
  lastConsumption,
  prepaidBillDescription,
  recentDemandSince,
  stockStatus,
  suggestedOrderQuantity,
  supplierOwes,
  type InvoiceLine,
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
  linePending,
} from '@maxi/shared';
import { ActorService } from '../auth/actor.service';
import { AuditService } from '../audit/audit.service';
import { assertRegisterOpen, closedMonthOf, today } from '../cash/cash-rules';
import { guarded } from '../common/prisma-errors';
import { productRefs } from '../inventory/product-helpers';
import { PRODUCT_SELECT, serializeProduct, type ProductRow } from '../inventory/product-serializer';
import { StockService } from '../inventory/stock.service';
import { recordBillPayment } from '../payables/bill-payment';
import { PricingService } from '../pricing/pricing.service';
import { PrismaService } from '../prisma/prisma.service';
import { buildOrderXlsx, orderFilename } from './order-xlsx';
import { refreshOrderStatus } from './receipt';
import { addToOrderBill } from './receipt-debt';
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
  supplier: { select: { id: true, name: true, email: true, phone: true, contactName: true, prepaid: true } },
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
          categoryId: true,
          supplierId: true,
          marginPct: true,
          costGross: true,
          salePrice: true,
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

/** La factura de contado de un pedido (la más reciente no anulada), como la necesita el pedido. */
interface PrepaidBillRow {
  id: string;
  amount: number;
  paidTotal: number;
  status: string;
}

const PREPAID_BILL_SELECT = { id: true, purchaseOrderId: true, description: true, amount: true, paidTotal: true, status: true } as const;

/** Las facturas DE CONTADO (no anuladas) de varios pedidos, por pedido. */
async function prepaidBillsOf(db: Tx | PrismaService, orderIds: readonly string[]): Promise<Map<string, PrepaidBillRow>> {
  const rows = await db.payable.findMany({
    where: { purchaseOrderId: { in: [...orderIds] }, status: { not: 'VOID' } },
    orderBy: { createdAt: 'asc' },
    select: PREPAID_BILL_SELECT,
  });
  const result = new Map<string, PrepaidBillRow>();
  for (const row of rows) if (row.purchaseOrderId && isPrepaidBill(row.description)) result.set(row.purchaseOrderId, row);
  return result;
}

function serializeOrder(row: OrderRow, bill: PrepaidBillRow | undefined): OrderDetail {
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
      pending: linePending(l),
      isClosed: l.isClosed,
      unitCost: l.unitCost,
      stockOnHand: p.stockOnHand,
      stockMin: p.stockMin,
      targetStock: p.targetStock,
      stockStatus: stockStatus(p.stockOnHand, p.stockMin, p.targetStock),
      categoryId: p.categoryId,
      productSupplierId: p.supplierId,
      ownMarginPct: p.marginPct,
      currentCostGross: p.costGross,
      salePrice: p.salePrice,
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
    prepaid: bill
      ? {
          payableId: bill.id,
          amount: bill.amount,
          paid: bill.paidTotal,
          status: bill.status,
          owed: supplierOwes({ amount: bill.amount, paid: bill.paidTotal, cancelled: row.status === 'CANCELLED', lines }),
        }
      : null,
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
    // Lo que ya está en un pedido abierto sale de «Por pedir» (2026-12-09, decisión del usuario), aunque no llegue al objetivo.
    covered: p.onOrder > 0,
    costGross: p.costGross,
    costWithIva: p.costWithIva,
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
    private readonly pricing: PricingService,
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
            select: { id: true, costGross: true, supplierId: true },
          });
          if (products.length !== input.lines.length) throw new UnprocessableEntityException('Algún producto no existe o está inactivo');
          // Cada producto es de UN proveedor (la identidad incluye al proveedor): no se pide a otro. Los que no tienen proveedor sí
          // se pueden pedir a cualquiera («Pedir a» en «Por pedir»).
          if (products.some((p) => p.supplierId !== null && p.supplierId !== input.supplierId)) {
            throw new UnprocessableEntityException('Algún producto es de otro proveedor: pídelo en el pedido de su proveedor');
          }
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
          if (input.prepayment)
            await this.recordPrepayment(tx, { orderId: order.id, number: order.number, supplierId: input.supplierId }, input.prepayment, userId, ip);
          return this.read(tx, order.id);
        }),
      'Se creó otro pedido al mismo tiempo. Intenta de nuevo.',
    );
  }

  /**
   * Pedido DE CONTADO: la factura del pedido nace con él, con el valor REAL de la factura del proveedor, y si se indica la cuenta se
   * paga de una vez (saldada). Al recibir no se crea otra factura (recordReceiptDebt respeta la que ya existe).
   */
  private async recordPrepayment(
    tx: Tx,
    order: { orderId: string; number: number; supplierId: string },
    prepayment: NonNullable<PurchaseOrderCreateInput['prepayment']>,
    userId: string,
    ip?: string,
  ): Promise<void> {
    if (prepayment.invoiceDate && prepayment.invoiceDate > today()) throw new UnprocessableEntityException('La fecha de la factura no puede ser futura');
    const code = formatOrderCode(order.number);
    const description = prepaidBillDescription(code);
    const bill = await tx.payable.create({
      data: {
        kind: 'SUPPLIER_INVOICE',
        description,
        reference: prepayment.reference,
        supplierId: order.supplierId,
        purchaseOrderId: order.orderId,
        amount: prepayment.amount,
        invoiceDate: prepayment.invoiceDate,
        status: 'OPEN',
        createdById: userId,
      },
      select: { id: true },
    });
    await this.audit.log(
      {
        entity: 'Payable',
        entityId: bill.id,
        action: 'CREATE',
        userId,
        ip,
        changes: { kind: 'SUPPLIER_INVOICE', amount: prepayment.amount, description, purchaseOrderId: order.orderId, prepaid: true },
      },
      tx,
    );
    if (!prepayment.payFromAccountId) return;

    const day = today();
    const { entryId } = await recordBillPayment(tx, {
      payableId: bill.id,
      accountId: prepayment.payFromAccountId,
      amount: prepayment.amount,
      day,
      note: `Pago de ${description}`,
      userId,
    });
    await tx.payable.update({ where: { id: bill.id }, data: { paidTotal: prepayment.amount, status: 'PAID' } });
    await this.audit.log(
      {
        entity: 'Payable',
        entityId: bill.id,
        action: 'PAYMENT',
        userId,
        ip,
        changes: { entryId, amount: prepayment.amount, accountId: prepayment.payFromAccountId, day, settled: true, balanceAfter: 0 },
      },
      tx,
    );
  }

  /**
   * Un pedido que termina CANCELADO sin que llegara nada no le debe nada al proveedor: su factura SIN pagos se anula sola. Una factura
   * con pagos no se toca: el pedido muestra lo que el proveedor debe devolver (decisión del usuario 2026-12-09, sin movimientos
   * automáticos de plata).
   */
  private async voidUnpaidBillsOfEmptyOrder(tx: Tx, orderId: string, userId: string, ip?: string): Promise<void> {
    const order = await tx.purchaseOrder.findUniqueOrThrow({
      where: { id: orderId },
      select: { number: true, status: true, lines: { select: { quantityReceived: true } } },
    });
    if (order.status !== 'CANCELLED' || order.lines.some((l) => l.quantityReceived > 0)) return;
    const bills = await tx.payable.findMany({ where: { purchaseOrderId: orderId, status: 'OPEN', paidTotal: 0 }, select: { id: true } });
    const reason = `Pedido ${formatOrderCode(order.number)} cancelado: no llegó nada`;
    for (const bill of bills) {
      await tx.payable.update({ where: { id: bill.id }, data: { status: 'VOID', voidedAt: new Date(), voidReason: reason } });
      await this.audit.log({ entity: 'Payable', entityId: bill.id, action: 'VOID', userId, ip, changes: { reason, automatic: true } }, tx);
    }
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
          lines: { select: { quantityOrdered: true, quantityReceived: true, isClosed: true, unitCost: true } },
        },
      }),
      this.prisma.purchaseOrder.count({ where }),
    ]);
    const bills = await prepaidBillsOf(
      this.prisma,
      rows.map((r) => r.id),
    );
    const owedOf = (r: (typeof rows)[number]) => {
      const bill = bills.get(r.id);
      return bill ? supplierOwes({ amount: bill.amount, paid: bill.paidTotal, cancelled: r.status === 'CANCELLED', lines: r.lines }) : 0;
    };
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
        supplierOwes: owedOf(r),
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

        // El flete es gasto el día en que queda pagada la factura del pedido (2026-12-12, decisión del usuario). De contado ya iba
        // en lo que se pagó al pedir: no se suma a nada. Si ese pago es de un mes ya cerrado, cuenta HOY (el mes no se reescribe) y
        // entonces la caja de hoy debe estar abierta.
        const prepaidBill = input.freight > 0 ? await this.prepaidBillOf(tx, id) : null;
        const freightToday = prepaidBill !== null && prepaidBill.paidOnClosedMonth;
        if (freightToday) await assertRegisterOpen(tx, 'FREIGHT');
        const rules = await this.pricing.loadRuleSet(tx);
        // Lo que llegó, como renglones de la factura del proveedor (para sumar a la deuda su total EXACTO, con flete e IVA).
        const invoiceLines: InvoiceLine[] = [];
        const arrived = async (productId: string, quantity: number, costGross: number | undefined, reason: string) => {
          // Con el precio bruto de la factura se crea el lote (costo real) y, si subió, el precio de venta.
          const lot = await this.stock.applyMovement(tx, {
            productId,
            type: 'IN',
            quantity,
            reason,
            userId,
            referenceType: 'PURCHASE_ORDER',
            referenceId: id,
            costGross,
          });
          await receiveGoods(tx, { productId, quantity, userId, unitCost: null, onlyOrderId: id, recordDebt: false });
          const product = await tx.product.findUniqueOrThrow({ where: { id: productId }, select: { supplierId: true } });
          // El precio bruto con que entró el lote (sin `costGross`, el que ya tenía el producto). Sin costo no se puede valorar.
          const gross = lot.costGross;
          if (gross)
            invoiceLines.push({ quantity, costGross: gross, discountPct: product.supplierId ? (rules.supplierDiscounts[product.supplierId] ?? 0) : 0 });
        };

        for (const item of input.lines) {
          const line = order.lines.find((l) => l.id === item.lineId);
          if (!line) throw new UnprocessableEntityException('Una de las líneas no pertenece a este pedido');
          // Lo que llega va al stock (también lo que pasa de lo pedido: lo de más es solo stock, pero sí va en la factura).
          if (item.quantity > 0) await arrived(line.productId, item.quantity, item.costGross, `Recepción pedido ${code}`);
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
            data: {
              orderId: id,
              productId: item.productId,
              quantityOrdered: item.quantity,
              quantityReceived: 0,
              unitCost: item.costGross ?? product.costGross,
            },
          });
          await arrived(item.productId, item.quantity, item.costGross, `Recepción pedido ${code} (producto agregado)`);
        }

        // La factura del pedido: mercancía con descuento e IVA y, a crédito, el flete con su IVA.
        const ivaPct = rules.general.ivaPct;
        const goods = invoiceTotals(invoiceLines, 0, ivaPct).total;
        const freightIvaValue = input.freight > 0 ? invoiceTotals(invoiceLines, input.freight, ivaPct).total - goods - input.freight : 0;
        await addToOrderBill(tx, { orderId: id, orderNumber: order.number, amount: goods, userId, whenLocked: 'skip' });
        if (input.freight > 0) {
          const amount = input.freight + freightIvaValue;
          const payableId = prepaidBill
            ? freightToday
              ? null
              : prepaidBill.id
            : await addToOrderBill(tx, {
                orderId: id,
                orderNumber: order.number,
                amount,
                userId,
                whenLocked: 'separate',
                separateDescription: `FLETE PEDIDO ${code}`,
              });
          await tx.purchaseFreight.create({
            data: { purchaseOrderId: id, day: today(), freight: input.freight, iva: freightIvaValue, amount, payableId, userId },
          });
        }
        await refreshOrderStatus(tx, id);
        await this.voidUnpaidBillsOfEmptyOrder(tx, id, userId, ip);

        await this.audit.log(
          {
            entity: 'PurchaseOrder',
            entityId: id,
            action: 'RECEIVE',
            userId,
            ip,
            changes: { lines: input.lines, extraLines: input.extraLines, ...(input.freight > 0 && { freight: input.freight, freightIva: freightIvaValue }) },
          },
          tx,
        );
        return this.read(tx, id);
      }),
    );
  }

  /** La factura «(DE CONTADO)» vigente del pedido (null si es a crédito) y si quedó pagada en un mes ya cerrado. */
  private async prepaidBillOf(tx: Prisma.TransactionClient, orderId: string): Promise<{ id: string; paidOnClosedMonth: boolean } | null> {
    const bills = await tx.payable.findMany({
      where: { purchaseOrderId: orderId, status: { not: 'VOID' } },
      select: { id: true, description: true, status: true },
    });
    const bill = bills.find((b) => isPrepaidBill(b.description));
    if (!bill) return null;
    if (bill.status !== 'PAID') return { id: bill.id, paidOnClosedMonth: false };
    const last = await tx.cashEntry.aggregate({ where: { payableId: bill.id, type: 'BILL_PAYMENT', voidedAt: null }, _max: { day: true } });
    const day = last._max.day;
    return { id: bill.id, paidOnClosedMonth: day !== null && (await closedMonthOf(tx, day)) !== null };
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
        await this.voidUnpaidBillsOfEmptyOrder(tx, id, userId, ip);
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
    const bills = await prepaidBillsOf(db, [id]);
    return serializeOrder(row, bills.get(id));
  }
}
