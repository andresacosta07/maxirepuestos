import { ConflictException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { StockError, computeMovement, searchTerms, type MovementListQuery, type MovementType, type StockMovementCreateInput } from '@maxi/shared';
import { ActorService } from '../auth/actor.service';
import { AuditService } from '../audit/audit.service';
import { dayRange } from '../common/day-range';
import { guarded } from '../common/prisma-errors';
import { PrismaService } from '../prisma/prisma.service';
import { receiveGoods } from '../purchasing/receive-goods';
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
  ) {}

  /**
   * Debe correr dentro de una transacción. Valida ANTES de escribir para que la persona reciba un mensaje claro.
   * SOLO mueve el stock (M-13 de AUDITORIA.md): asignar una entrada a los pedidos y crear la deuda con el proveedor lo hace,
   * explícitamente, quien registra la mercancía que llegó (`receiveGoods`).
   */
  async applyMovement(tx: Tx, args: MovementArgs): Promise<{ movement: MovementRow }> {
    const product = await tx.product.findUnique({ where: { id: args.productId }, select: { stockOnHand: true } });
    if (!product) throw new NotFoundException('Producto no encontrado');

    let result;
    try {
      result = computeMovement(product.stockOnHand, args.type, args.quantity);
    } catch (error) {
      if (error instanceof StockError) throw new UnprocessableEntityException(error.message);
      throw error;
    }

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
        reason: args.reason,
        referenceType: args.referenceType,
        referenceId: args.referenceId,
        userId: args.userId,
      },
      select: MOVEMENT_SELECT,
    });

    return { movement };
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
        const { movement } = await this.applyMovement(tx, { ...input, userId });
        // Una entrada manual de mercancía se asigna a los pedidos abiertos y crea (o suma) la factura estimada del proveedor.
        const receipts = input.type === 'IN' ? await receiveGoods(tx, { productId: input.productId, quantity: input.quantity, userId }) : [];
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
        // receivedAgainst le dice a la persona a qué pedidos se asignó esta entrada.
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
