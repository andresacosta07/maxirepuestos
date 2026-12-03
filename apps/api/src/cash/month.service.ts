import { Injectable, UnprocessableEntityException } from '@nestjs/common';
import {
  addDays,
  daysBetween,
  isBonusMonth,
  monthExpenses,
  monthFirstDay,
  monthLastDay,
  monthUtility,
  outflowsByAccount,
  ownerPayOf,
  shareOut,
  type MonthCloseInput,
  type MonthFigures,
  savedSaleProfit,
  totalProfit,
  type MonthRow,
  type MonthView,
} from '@maxi/shared';
import { AuditService } from '../audit/audit.service';
import { ActorService } from '../auth/actor.service';
import { guarded } from '../common/prisma-errors';
import { PrismaService } from '../prisma/prisma.service';
import { assertEditableDay, today } from './cash-rules';
import { endOfDay, startOfDay } from '../common/day-range';
import { assertFunds, readSettings, type Db } from './cash-ledger';

const groupOf = (month: string): string => `MONTH:${month}`;

/** Lo que el mes ganó y gastó, según lo registrado (ventas con el costo guardado en cada línea, movimientos y facturas pagadas). */
async function figuresOf(db: Db, month: string): Promise<MonthFigures> {
  const first = monthFirstDay(month);
  const last = monthLastDay(month);
  const sales = await db.sale.findMany({
    where: { status: { not: 'VOID' }, createdAt: { gte: startOfDay(first), lte: endOfDay(last) } },
    select: {
      laborTotal: true,
      mechanicTotal: true,
      commission: true,
      lines: { select: { type: true, quantity: true, unitPrice: true, lineTotal: true, unitCost: true } },
    },
  });
  // La utilidad de las ventas sale de packages/shared (la misma fórmula que la utilidad de cada venta).
  const { productsProfit, usedParts, outsideParts, laborShop, commission: commissions } = totalProfit(sales.map(savedSaleProfit));

  const entries = await db.cashEntry.findMany({
    where: { voidedAt: null, day: { gte: first, lte: last }, type: { in: ['EXPENSE', 'LUNCH', 'FEE', 'BILL_PAYMENT', 'DISCREPANCY'] } },
    select: { type: true, amount: true, payableId: true },
  });
  const payableIds = [...new Set(entries.flatMap((e) => (e.type === 'BILL_PAYMENT' && e.payableId ? [e.payableId] : [])))];
  const kinds = new Map((await db.payable.findMany({ where: { id: { in: payableIds } }, select: { id: true, kind: true } })).map((p) => [p.id, p.kind]));

  const total = (predicate: (e: (typeof entries)[number]) => boolean) => entries.filter(predicate).reduce((sum, e) => sum + Math.abs(e.amount), 0);
  return {
    productsProfit,
    // Repuestos de segunda + lo que se ganó con los comprados por fuera (venta − compra). La compra NO es un gasto del mes: su costo
    // ya está descontado en esa ganancia (si también restara como gasto, se descontaría dos veces).
    usedParts: usedParts + outsideParts,
    laborShop,
    commissions,
    expensesMisc: total((e) => e.type === 'EXPENSE'),
    expensesLunch: total((e) => e.type === 'LUNCH'),
    expensesFees: total((e) => e.type === 'FEE'),
    // Una factura de proveedor se paga con el costo de lo vendido, así que no es un gasto del mes.
    expensesBills: total((e) => e.type === 'BILL_PAYMENT' && kinds.get(e.payableId ?? '') !== 'SUPPLIER_INVOICE'),
    discrepancy: entries.filter((e) => e.type === 'DISCREPANCY').reduce((sum, e) => sum + e.amount, 0),
  };
}

/**
 * El día en que se registran los pagos del mes. Si se cierra su último día (ese día ya está contado y cerrado), van al PRIMER día
 * del mes siguiente: la plata sale después del conteo, así que el saldo inicial del día siguiente ya no la tiene. Si se cierra
 * después, van a hoy.
 */
export function payoutDay(month: string, now: string = today()): string {
  const last = monthLastDay(month);
  return now > last ? now : addDays(last, 1);
}

/** Por qué un mes no se puede cerrar (null = sí se puede). */
async function closeBlock(db: Db, month: string, openingDate: string | null): Promise<string | null> {
  if (!openingDate) return 'Primero escribe los saldos iniciales en Cierre de caja';
  const last = monthLastDay(month);
  if (last < openingDate) return 'Ese mes es anterior al inicio de los libros';
  // Se puede cerrar desde su ÚLTIMO día (una vez cerrado ese día), no solo cuando el mes ya terminó.
  if (today() < last) return `El mes se puede cerrar desde su último día (${last}), después de cerrar ese día`;
  const row = await db.monthClose.findUnique({ where: { month }, select: { status: true } });
  if (row?.status === 'CLOSED') return 'Ese mes ya está cerrado';
  const from = monthFirstDay(month) > openingDate ? monthFirstDay(month) : openingDate;
  const closed = new Set((await db.cashDay.findMany({ where: { status: 'CLOSED', day: { gte: from, lte: last } }, select: { day: true } })).map((d) => d.day));
  const missing = daysBetween(from, last).find((day) => !closed.has(day));
  return missing ? `Faltan días por cerrar en ese mes (el primero: ${missing})` : null;
}

@Injectable()
export class MonthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly actor: ActorService,
  ) {}

  /** La utilidad del mes, cómo se puede repartir y si ya se puede cerrar. */
  async view(month: string): Promise<MonthView> {
    const settings = await readSettings(this.prisma);
    const figures = await figuresOf(this.prisma, month);
    const utility = monthUtility(figures);
    const { kept, distributable } = shareOut(utility, settings.investmentKeep);
    const row = await this.prisma.monthClose.findUnique({ where: { month } });
    const closed = row?.status === 'CLOSED' ? row : null;
    const lastClosed = await this.prisma.monthClose.findFirst({ where: { status: 'CLOSED' }, orderBy: { month: 'desc' }, select: { month: true } });
    const blockedReason = await closeBlock(this.prisma, month, settings.openingDate);
    return {
      month,
      status: closed ? ('CLOSED' as const) : ('OPEN' as const),
      canClose: blockedReason === null,
      blockedReason,
      /** El día en que quedarían los pagos si se cerrara ahora. */
      payoutDay: payoutDay(month),
      canReopen: closed !== null && lastClosed?.month === month,
      bonusMonth: isBonusMonth(month),
      investmentKeep: settings.investmentKeep,
      figures: { ...figures, expenses: monthExpenses(figures) },
      utility,
      kept,
      distributable,
      closed: closed
        ? {
            day: closed.day,
            utility: closed.utility,
            investmentKept: closed.investmentKept,
            sellerPay: closed.sellerPay,
            mechanicBonus: closed.mechanicBonus,
            ownerPay: closed.ownerPay,
            closedAt: closed.closedAt?.toISOString() ?? null,
            reopenCount: closed.reopenCount,
          }
        : null,
    };
  }

  async list(): Promise<MonthRow[]> {
    const rows = await this.prisma.monthClose.findMany({ where: { status: 'CLOSED' }, orderBy: { month: 'desc' }, take: 60 });
    return rows.map((r) => ({
      month: r.month,
      utility: r.utility,
      investmentKept: r.investmentKept,
      sellerPay: r.sellerPay,
      mechanicBonus: r.mechanicBonus,
      ownerPay: r.ownerPay,
      closedAt: r.closedAt?.toISOString() ?? null,
      reopenCount: r.reopenCount,
    }));
  }

  /**
   * Cierra el mes (una transacción): recalcula la utilidad, deja la inversión en el negocio y paga desde las cuentas elegidas: al
   * vendedor, la bonificación del mecánico (junio y diciembre) y a los dueños (lo que queda). Los pagos son movimientos de hoy,
   * así el activo queda igual a lo que se pagó.
   */
  async close(month: string, input: MonthCloseInput, ip?: string) {
    const userId = await this.actor.getId();
    await guarded(
      () =>
        this.prisma.$transaction(async (tx) => {
          const settings = await readSettings(tx);
          const blocked = await closeBlock(tx, month, settings.openingDate);
          if (blocked) throw new UnprocessableEntityException(blocked);
          const day = payoutDay(month);
          const openingDate = await assertEditableDay(tx, settings, day, day);

          const figures = await figuresOf(tx, month);
          const utility = monthUtility(figures);
          const { kept } = shareOut(utility, settings.investmentKeep);
          const sellerPay = input.sellerPay?.amount ?? 0;
          const bonus = input.mechanicBonus?.amount ?? 0;
          if (bonus > 0 && !isBonusMonth(month)) throw new UnprocessableEntityException('La bonificación al mecánico solo se paga en junio y diciembre');
          const ownerPay = ownerPayOf(utility, settings.investmentKeep, sellerPay, bonus);
          if (ownerPay === null) throw new UnprocessableEntityException('Los pagos superan lo que se puede repartir de la utilidad');
          const ownerGiven = input.owner.reduce((sum, o) => sum + o.amount, 0);
          if (ownerGiven !== ownerPay)
            throw new UnprocessableEntityException(`El pago a los dueños debe sumar exactamente lo que queda de la utilidad (${ownerPay})`);

          const accountIds = [
            ...new Set([input.sellerPay?.accountId, input.mechanicBonus?.accountId, ...input.owner.map((o) => o.accountId)].flatMap((a) => (a ? [a] : []))),
          ];
          if ((await tx.paymentAccount.count({ where: { id: { in: accountIds }, isActive: true } })) !== accountIds.length) {
            throw new UnprocessableEntityException('Alguna cuenta no existe o está desactivada');
          }

          const base = { day, source: 'MONTH', groupId: groupOf(month), createdById: userId };
          const entries = [
            ...(input.sellerPay
              ? [
                  {
                    ...base,
                    type: 'SELLER_PAY',
                    accountId: input.sellerPay.accountId,
                    amount: -input.sellerPay.amount,
                    note: `Pago al vendedor · cierre de ${month}`,
                  },
                ]
              : []),
            ...(input.mechanicBonus
              ? [
                  {
                    ...base,
                    type: 'MECHANIC_BONUS',
                    accountId: input.mechanicBonus.accountId,
                    amount: -input.mechanicBonus.amount,
                    note: `Bonificación al mecánico · cierre de ${month}`,
                  },
                ]
              : []),
            ...input.owner.map((o) => ({
              ...base,
              type: 'OWNER_WITHDRAWAL',
              accountId: o.accountId,
              amount: -o.amount,
              note: `Pago a los dueños · cierre de ${month}`,
            })),
          ];
          // Sin saldo no sale plata (2026-12-01): cada cuenta debe tener lo que se paga desde ella.
          await assertFunds(tx, openingDate, day, outflowsByAccount(entries));
          if (entries.length > 0) await tx.cashEntry.createMany({ data: entries });

          const data = {
            status: 'CLOSED',
            day,
            productsProfit: figures.productsProfit,
            usedParts: figures.usedParts,
            laborShop: figures.laborShop,
            commissions: figures.commissions,
            expenses: monthExpenses(figures),
            discrepancy: figures.discrepancy,
            utility,
            investmentKept: kept,
            sellerPay,
            mechanicBonus: bonus,
            ownerPay,
            closedAt: new Date(),
            closedById: userId,
          };
          await tx.monthClose.upsert({ where: { month }, update: data, create: { month, ...data } });
          await this.audit.log(
            {
              entity: 'MonthClose',
              entityId: month,
              action: 'CLOSE',
              userId,
              ip,
              changes: { utility, investmentKept: kept, sellerPay, mechanicBonus: bonus, ownerPay },
            },
            tx,
          );
        }),
      'Se cerró otro mes al mismo tiempo. Intenta de nuevo.',
    );
    return this.view(month);
  }

  /** Solo el último mes cerrado, por un administrador y con motivo. Sus pagos se anulan (su día debe seguir abierto). */
  async reopen(month: string, reason: string, ip?: string) {
    const userId = await this.actor.getId();
    await guarded(() =>
      this.prisma.$transaction(async (tx) => {
        const last = await tx.monthClose.findFirst({ where: { status: 'CLOSED' }, orderBy: { month: 'desc' } });
        if (!last) throw new UnprocessableEntityException('No hay meses cerrados');
        if (last.month !== month)
          throw new UnprocessableEntityException(month < last.month ? `Para reabrir ${month}, reabre primero ${last.month}` : 'Ese mes no está cerrado');
        await assertEditableDay(tx, await readSettings(tx), last.day, last.day > today() ? last.day : today());
        await tx.cashEntry.updateMany({
          where: { groupId: groupOf(month), voidedAt: null },
          data: { voidedAt: new Date(), voidedById: userId, voidReason: `Cierre de mes reabierto: ${reason}` },
        });
        await tx.monthClose.update({ where: { month }, data: { status: 'OPEN', closedAt: null, closedById: null, reopenCount: { increment: 1 } } });
        await this.audit.log(
          {
            entity: 'MonthClose',
            entityId: month,
            action: 'REOPEN',
            userId,
            ip,
            changes: { reason, previous: { utility: last.utility, sellerPay: last.sellerPay, mechanicBonus: last.mechanicBonus, ownerPay: last.ownerPay } },
          },
          tx,
        );
      }),
    );
    return this.view(month);
  }
}
