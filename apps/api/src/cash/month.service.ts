import { Injectable, UnprocessableEntityException } from '@nestjs/common';
import {
  addDays,
  daysBetween,
  isBonusMonth,
  monthExpenses,
  monthFirstDay,
  monthLastDay,
  monthUtility,
  ownerPayOf,
  shareOut,
  type MonthCloseInput,
  type MonthFigures,
} from '@maxi/shared';
import { AuditService } from '../audit/audit.service';
import { ActorService } from '../auth/actor.service';
import { guarded } from '../common/prisma-errors';
import { PrismaService } from '../prisma/prisma.service';
import { assertEditableDay, today } from './cash.service';
import { endOfDay, readSettings, startOfDay, type Db } from './cash-ledger';

const groupOf = (month: string): string => `MONTH:${month}`;

/** What the month earned and spent, from what is recorded (sales with the cost saved on each line, movements and bills paid). */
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
  let productsProfit = 0;
  let usedParts = 0;
  let laborShop = 0;
  let commissions = 0;
  for (const sale of sales) {
    laborShop += sale.laborTotal - sale.mechanicTotal;
    commissions += sale.commission;
    for (const line of sale.lines) {
      if (line.type === 'PRODUCT') productsProfit += (line.unitPrice - (line.unitCost ?? 0)) * line.quantity;
      else if (line.type === 'USED_PART') usedParts += line.lineTotal;
    }
  }

  const entries = await db.cashEntry.findMany({
    where: { voidedAt: null, day: { gte: first, lte: last }, type: { in: ['EXPENSE', 'LUNCH', 'FEE', 'BILL_PAYMENT', 'DISCREPANCY'] } },
    select: { type: true, amount: true, payableId: true },
  });
  const payableIds = [...new Set(entries.flatMap((e) => (e.type === 'BILL_PAYMENT' && e.payableId ? [e.payableId] : [])))];
  const kinds = new Map((await db.payable.findMany({ where: { id: { in: payableIds } }, select: { id: true, kind: true } })).map((p) => [p.id, p.kind]));

  const total = (predicate: (e: (typeof entries)[number]) => boolean) => entries.filter(predicate).reduce((sum, e) => sum + Math.abs(e.amount), 0);
  return {
    productsProfit,
    usedParts,
    laborShop,
    commissions,
    expensesMisc: total((e) => e.type === 'EXPENSE'),
    expensesLunch: total((e) => e.type === 'LUNCH'),
    expensesFees: total((e) => e.type === 'FEE'),
    // A supplier invoice is paid with the cost of what was sold, so it is not an expense of the month.
    expensesBills: total((e) => e.type === 'BILL_PAYMENT' && kinds.get(e.payableId ?? '') !== 'SUPPLIER_INVOICE'),
    discrepancy: entries.filter((e) => e.type === 'DISCREPANCY').reduce((sum, e) => sum + e.amount, 0),
  };
}

/**
 * The day the month's payouts are booked on. Closed on its last day (that day is already counted and closed), they go to the FIRST
 * day of the next month: the money is taken out after the count, so the next day's opening balance already lacks it. Closed later, today.
 */
export function payoutDay(month: string, now: string = today()): string {
  const last = monthLastDay(month);
  return now > last ? now : addDays(last, 1);
}

/** Why a month cannot be closed (null = it can). */
async function closeBlock(db: Db, month: string, openingDate: string | null): Promise<string | null> {
  if (!openingDate) return 'Primero escribe los saldos iniciales en Cierre de caja';
  const last = monthLastDay(month);
  if (last < openingDate) return 'Ese mes es anterior al inicio de los libros';
  // It can be closed from its LAST day on (once that day is closed), not only after the month is over.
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

  /** The month's profit, how it can be shared and whether it can be closed now. */
  async view(month: string) {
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
      /** The day the payouts would be booked on if it were closed now. */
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

  async list() {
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
   * Closes the month (one transaction): recomputes the profit, leaves the investment in the business and pays out of the accounts
   * that are chosen: the salesperson, the mechanic's bonus (June and December) and the owners (what is left). The payouts are
   * movements of today, so the assets stay in line with what was paid.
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
          await assertEditableDay(tx, settings, day, day);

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

  /** Only the last closed month, by an administrator, with a reason. Its payouts are voided (their day must still be open). */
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
