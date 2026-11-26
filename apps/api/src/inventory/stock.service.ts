import { ConflictException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { StockError, computeMovement, searchTerms, type MovementListQuery, type MovementType, type StockMovementCreateInput } from '@maxi/shared';
import { ActorService } from '../auth/actor.service';
import { AuditService } from '../audit/audit.service';
import { dayRange } from '../common/day-range';
import { guarded } from '../common/prisma-errors';
import { PrismaService } from '../prisma/prisma.service';
import { applyReceipt, type ReceiptMatch } from '../purchasing/receipt';
import { recordReceiptDebt } from '../purchasing/receipt-debt';
import { serializeMovement } from './product-serializer';

type Tx = Prisma.TransactionClient;

export interface MovementArgs {
  productId: string;
  type: MovementType;
  quantity: number;
  reason: string;
  userId: string;
  referenceType?: string;
  referenceId?: string;
}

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
    select: { sku: true, manufacturerRef: true, brand: { select: { name: true } }, position: { select: { name: true } }, side: { select: { name: true } } },
  },
  user: { select: { name: true } },
} satisfies Prisma.StockMovementSelect;

type MovementRow = Prisma.StockMovementGetPayload<{ select: typeof MOVEMENT_SELECT }>;

/** The kardex. `stock_on_hand` only changes here, together with its movement, in one transaction. */
@Injectable()
export class StockService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly actor: ActorService,
  ) {}

  /**
   * Must run inside a transaction. Validates BEFORE writing so the user gets a clear message.
   * An IN movement is matched against the product's open purchase orders (
eceipts).
   */
  async applyMovement(tx: Tx, args: MovementArgs): Promise<{ movement: MovementRow; receipts: ReceiptMatch[] }> {
    const product = await tx.product.findUnique({ where: { id: args.productId }, select: { stockOnHand: true } });
    if (!product) throw new NotFoundException('Producto no encontrado');

    let result;
    try {
      result = computeMovement(product.stockOnHand, args.type, args.quantity);
    } catch (error) {
      if (error instanceof StockError) throw new UnprocessableEntityException(error.message);
      throw error;
    }

    // Optimistic lock: only update if nobody changed the stock since we read it.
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
        reason: args.reason,
        referenceType: args.referenceType,
        referenceId: args.referenceId,
        userId: args.userId,
      },
      select: MOVEMENT_SELECT,
    });

    const fromOrder = args.referenceType === 'PURCHASE_ORDER' ? args.referenceId : undefined;
    const receipts = args.type === 'IN' ? await applyReceipt(tx, args.productId, args.quantity, fromOrder) : [];
    // What arrived against an order is owed to the supplier: its bill is made (or increased) automatically.
    await recordReceiptDebt(tx, args.productId, args.userId, receipts);
    return { movement, receipts };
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
        const { movement, receipts } = await this.applyMovement(tx, { ...input, userId });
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
            changes: { productId: input.productId, type: input.type, quantity: input.quantity, reason: input.reason },
          },
          tx,
        );
        // receivedAgainst tells the user which purchase orders this entry was assigned to.
        return {
          ...serializeMovement(movement),
          receivedAgainst: receipts.map((r) => ({ orderNumber: r.orderNumber, quantity: r.quantity, status: r.orderStatus })),
        };
      }),
    );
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
