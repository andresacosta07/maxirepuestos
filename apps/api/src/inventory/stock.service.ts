import { ConflictException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  StockError,
  computeMovement,
  lotsInFifoOrder,
  pricingLot,
  type LotSource,
  type ProductLot,
  searchTerms,
  unitCostOf,
  type MovementListQuery,
  type MovementType,
  type StockMovementCreateInput,
} from '@maxi/shared';
import { ActorService } from '../auth/actor.service';
import { AuditService } from '../audit/audit.service';
import { dayRange } from '../common/day-range';
import { guarded } from '../common/prisma-errors';
import { PricingService } from '../pricing/pricing.service';
import { PrismaService } from '../prisma/prisma.service';
import { receiveGoods } from '../purchasing/receive-goods';
import { priceColumns, priceOrFail } from './product-helpers';
import { serializeMovement } from './product-serializer';
import { addLot, applyReturn, applyTake, openLots, planReturn, planTake, type LotCost } from './stock-lots';

type Tx = Prisma.TransactionClient;

export interface MovementArgs {
  productId: string;
  type: MovementType;
  quantity: number;
  reason: string;
  userId: string;
  referenceType?: string;
  referenceId?: string;
  /** Entradas: precio bruto por unidad con el que llegó (vacío = el precio bruto actual del producto). */
  costGross?: number;
}

const PRODUCT_COST_SELECT = {
  id: true,
  stockOnHand: true,
  costGross: true,
  costNet: true,
  costWithIva: true,
  salePrice: true,
  supplierId: true,
  categoryId: true,
  marginPct: true,
} satisfies Prisma.ProductSelect;
type ProductCost = Prisma.ProductGetPayload<{ select: typeof PRODUCT_COST_SELECT }>;

export const MOVEMENT_SELECT = {
  id: true,
  productId: true,
  type: true,
  quantity: true,
  signedDelta: true,
  stockBefore: true,
  stockAfter: true,
  reason: true,
  referenceType: true,
  referenceId: true,
  createdAt: true,
  product: {
    select: {
      sku: true,
      manufacturerRef: true,
      applicationText: true,
      brand: { select: { name: true } },
      category: { select: { name: true } },
      position: { select: { name: true } },
      side: { select: { name: true } },
    },
  },
  user: { select: { name: true } },
} satisfies Prisma.StockMovementSelect;

type MovementRow = Prisma.StockMovementGetPayload<{ select: typeof MOVEMENT_SELECT }>;

/** El kardex. `stock_on_hand` solo cambia aquí, junto con su movimiento, en una transacción. */
@Injectable()
export class StockService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly actor: ActorService,
    private readonly pricing: PricingService,
  ) {}

  /**
   * Debe correr dentro de una transacción. Valida ANTES de escribir para que la persona reciba un mensaje claro.
   * SOLO mueve el stock (M-13 de AUDITORIA.md): asignar una entrada a los pedidos y crear la deuda con el proveedor lo hace,
   * explícitamente, quien registra la mercancía que llegó (`receiveGoods`).
   *
   * LOTES (2026-12-11): una entrada crea un lote con su costo (`costGross` = precio bruto con que llegó; vacío = el del producto);
   * una salida toma del lote más antiguo (PEPS); la anulación de una venta devuelve a los lotes de donde salió. Devuelve
   * `unitCost` = costo con IVA por unidad de lo que entró o salió (lo guarda la venta). Después ajusta el precio de venta al
   * lote más caro que quede (shared `pricingLot`).
   */
  async applyMovement(tx: Tx, args: MovementArgs): Promise<{ movement: MovementRow; unitCost: number | null; costGross: number | null }> {
    const product = await tx.product.findUnique({ where: { id: args.productId }, select: PRODUCT_COST_SELECT });
    if (!product) throw new NotFoundException('Producto no encontrado');

    let result;
    try {
      result = computeMovement(product.stockOnHand, args.type, args.quantity);
    } catch (error) {
      if (error instanceof StockError) throw new UnprocessableEntityException(error.message);
      throw error;
    }

    const lots = await this.planLots(tx, product, args, result.signedDelta < 0);

    // Bloqueo optimista: solo se actualiza si nadie cambió el stock desde que se leyó.
    const updated = await tx.product.updateMany({
      where: { id: args.productId, stockOnHand: product.stockOnHand },
      data: { stockOnHand: result.stockAfter },
    });
    if (updated.count !== 1) {
      throw new ConflictException('El stock cambió mientras se registraba el movimiento. Intenta de nuevo.');
    }

    const movement = await tx.stockMovement.create({
      data: {
        productId: args.productId,
        type: args.type,
        quantity: args.quantity,
        signedDelta: result.signedDelta,
        stockBefore: product.stockOnHand,
        stockAfter: result.stockAfter,
        unitCost: lots.unitCost,
        reason: args.reason,
        referenceType: args.referenceType,
        referenceId: args.referenceId,
        userId: args.userId,
      },
      select: MOVEMENT_SELECT,
    });
    await lots.apply(movement.id);
    // Al crear el producto su precio ya sale de ese mismo costo: no hay nada que ajustar.
    if (args.type !== 'INITIAL') await this.syncPriceToLots(tx, product, args.userId, args.type === 'IN' ? 'RECEIPT' : 'LOT_CHANGE');

    return { movement, unitCost: lots.unitCost, costGross: lots.costGross };
  }

  /** Qué hará el movimiento con los lotes (se calcula antes de escribir, para que el kardex nazca con el costo). */
  private async planLots(
    tx: Tx,
    product: ProductCost,
    args: MovementArgs,
    isOut: boolean,
  ): Promise<{ unitCost: number | null; costGross: number | null; apply: (movementId: string) => Promise<void> }> {
    if (isOut) {
      const takes = await planTake(tx, product.id, args.quantity);
      return { unitCost: unitCostOf(takes), costGross: null, apply: (movementId) => applyTake(tx, takes, movementId) };
    }
    const stored: LotCost = { costGross: product.costGross, costNet: product.costNet, costWithIva: product.costWithIva };
    if (args.type === 'ADJUST_IN' && args.referenceType === 'SALE_VOID' && args.referenceId) {
      const { back, missing } = await planReturn(tx, { productId: product.id, saleId: args.referenceId, quantity: args.quantity });
      const all = missing > 0 ? [...back, { lotId: 'nuevo', quantity: missing, costWithIva: stored.costWithIva }] : back;
      return {
        unitCost: unitCostOf(all),
        costGross: null,
        apply: async (movementId) => {
          await applyReturn(tx, back, movementId);
          // Ventas de antes de los lotes: sin rastro de dónde salieron, vuelven como un lote nuevo al costo actual.
          if (missing > 0) await addLot(tx, { productId: product.id, movementId, source: 'ADJUST_IN', quantity: missing, cost: stored });
        },
      };
    }
    const cost = args.costGross !== undefined && args.costGross !== product.costGross ? await this.costOf(tx, product, args.costGross) : stored;
    const source = args.type === 'ADJUST_IN' ? 'ADJUST_IN' : args.type === 'INITIAL' ? 'INITIAL' : 'IN';
    return {
      unitCost: cost.costWithIva,
      costGross: cost.costGross,
      apply: (movementId) => addLot(tx, { productId: product.id, movementId, source, quantity: args.quantity, cost }),
    };
  }

  /** Neto y costo con IVA de un precio bruto, con la regla única de precios (descuento del proveedor, IVA general). */
  private async costOf(tx: Tx, product: ProductCost, costGross: number): Promise<LotCost> {
    const price = priceOrFail(
      { id: product.id, supplierId: product.supplierId, categoryId: product.categoryId, costGross, ownMarginPct: product.marginPct },
      await this.pricing.loadRuleSet(tx),
    );
    return { costGross, costNet: price.costNet, costWithIva: price.costWithIva };
  }

  /**
   * El precio de venta lo fija el lote MÁS CARO que aún tiene unidades (decisión del usuario 2026-12-11): si llegó mercancía más
   * cara, todo sube ya; si llegó más barata, baja solo cuando se acaben las unidades caras. Deja historial de precio y auditoría.
   */
  private async syncPriceToLots(tx: Tx, product: ProductCost, userId: string, source: 'RECEIPT' | 'LOT_CHANGE'): Promise<void> {
    const lot = pricingLot(await openLots(tx, product.id));
    if (!lot || lot.costGross === product.costGross) return;
    let price;
    try {
      price = priceOrFail(
        { id: product.id, supplierId: product.supplierId, categoryId: product.categoryId, costGross: lot.costGross, ownMarginPct: product.marginPct },
        await this.pricing.loadRuleSet(tx),
      );
    } catch (error) {
      // Una venta no se bloquea porque no se pueda calcular el precio nuevo: el producto conserva el que tiene.
      if (source === 'LOT_CHANGE' && error instanceof UnprocessableEntityException) return;
      throw error;
    }
    await tx.product.update({ where: { id: product.id }, data: { costGross: lot.costGross, ...priceColumns(price) } });
    await tx.priceHistory.create({
      data: {
        productId: product.id,
        source,
        oldValues: JSON.stringify({ salePrice: product.salePrice, costNet: product.costNet }),
        newValues: JSON.stringify({ salePrice: price.salePrice, costNet: price.costNet }),
        userId,
      },
    });
    await this.audit.log(
      {
        entity: 'Product',
        entityId: product.id,
        action: 'UPDATE',
        userId,
        changes: {
          reason: source === 'RECEIPT' ? 'Llegó mercancía más cara: todo el stock pasa al precio nuevo' : 'Se acabó el lote que fijaba el precio',
          costGross: { before: product.costGross, after: lot.costGross },
          salePrice: { before: product.salePrice, after: price.salePrice },
        },
      },
      tx,
    );
  }

  /**
   * Deja el stock de un producto en una cantidad exacta (la CANTIDAD de una importación) con UN movimiento de ajuste. El stock
   * actual se lee DENTRO de la transacción del movimiento (B-15 de AUDITORIA.md): una venta hecha en el mismo momento no puede
   * dejarlo distinto de lo contado. Devuelve true si el stock cambió.
   */
  async setStockTo(productId: string, quantity: number, reason: string, ip?: string): Promise<boolean> {
    const userId = await this.actor.getId();
    return guarded(() =>
      this.prisma.$transaction(async (tx) => {
        const { stockOnHand } = await tx.product.findUniqueOrThrow({ where: { id: productId }, select: { stockOnHand: true } });
        const difference = quantity - stockOnHand;
        if (difference === 0) return false;
        const type = difference > 0 ? 'ADJUST_IN' : 'ADJUST_OUT';
        const amount = Math.abs(difference);
        const { movement } = await this.applyMovement(tx, { productId, type, quantity: amount, reason, userId });
        await this.audit.log(
          { entity: 'StockMovement', entityId: movement.id, action: 'CREATE', userId, ip, changes: { productId, type, quantity: amount, reason } },
          tx,
        );
        return true;
      }),
    );
  }

  async register(input: StockMovementCreateInput, ip?: string) {
    const userId = await this.actor.getId();
    return guarded(() =>
      this.prisma.$transaction(async (tx) => {
        const { movement, unitCost } = await this.applyMovement(tx, { ...input, userId });
        // Una entrada manual de mercancía se asigna a los pedidos abiertos y crea (o suma) la factura del proveedor con su costo real.
        const receipts = input.type === 'IN' ? await receiveGoods(tx, { productId: input.productId, quantity: input.quantity, userId, unitCost }) : [];
        for (const r of receipts) {
          await this.audit.log(
            {
              entity: 'PurchaseOrder',
              entityId: r.orderId,
              action: 'RECEIVE',
              userId,
              ip,
              changes: { productId: input.productId, quantity: r.quantity, status: r.orderStatus },
            },
            tx,
          );
        }
        await this.audit.log(
          {
            entity: 'StockMovement',
            entityId: movement.id,
            action: 'CREATE',
            userId,
            ip,
            changes: { productId: input.productId, type: input.type, quantity: input.quantity, reason: input.reason, costGross: input.costGross },
          },
          tx,
        );
        // receivedAgainst le dice a la persona a qué pedidos se asignó esta entrada.
        return {
          ...serializeMovement(movement),
          receivedAgainst: receipts.map((r) => ({ orderNumber: r.orderNumber, quantity: r.quantity, status: r.orderStatus })),
        };
      }),
    );
  }

  /** Los lotes con unidades (en el orden en que se venden) y los últimos 10 que ya se acabaron. */
  async lots(productId: string): Promise<{ items: ProductLot[] }> {
    const exists = await this.prisma.product.findUnique({ where: { id: productId }, select: { id: true } });
    if (!exists) throw new NotFoundException('Producto no encontrado');
    const select = {
      id: true,
      source: true,
      createdAt: true,
      costGross: true,
      costNet: true,
      costWithIva: true,
      quantityIn: true,
      quantityLeft: true,
    } satisfies Prisma.StockLotSelect;
    const [open, empty] = await Promise.all([
      this.prisma.stockLot.findMany({ where: { productId, quantityLeft: { gt: 0 } }, select }),
      this.prisma.stockLot.findMany({ where: { productId, quantityLeft: 0 }, select, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 10 }),
    ]);
    const ordered = lotsInFifoOrder(open);
    const pricing = pricingLot(ordered);
    const items = [...ordered, ...lotsInFifoOrder(empty)].map((l, i) => ({
      ...l,
      source: l.source as LotSource,
      createdAt: l.createdAt.toISOString(),
      setsPrice: l.id === pricing?.id,
      sellsNext: i === 0 && l.quantityLeft > 0,
    }));
    return { items };
  }

  async list(query: MovementListQuery) {
    const range = dayRange(query.from, query.to);
    const terms = searchTerms(query.q ?? '');
    const where: Prisma.StockMovementWhereInput = {
      ...(query.productId && { productId: query.productId }),
      ...(query.type && { type: query.type }),
      ...(range && { createdAt: range }),
      ...(terms.length > 0 && { product: { AND: terms.map((term) => ({ searchText: { contains: term } })) } }),
    };
    const [rows, total] = await Promise.all([
      this.prisma.stockMovement.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select: MOVEMENT_SELECT,
      }),
      this.prisma.stockMovement.count({ where }),
    ]);
    return { items: rows.map(serializeMovement), total, page: query.page, pageSize: query.pageSize };
  }
}
