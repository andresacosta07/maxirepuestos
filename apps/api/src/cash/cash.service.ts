import { randomUUID } from 'node:crypto';
import { Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  addDays,
  bogotaDay,
  daysBetween,
  expectedBalance,
  isSaturday,
  type CashCloseInput,
  type CashEntryCreateInput,
  type CashSetupInput,
  type CashSettingsUpdateInput,
  type CashTransferInput,
} from '@maxi/shared';
import { AuditService } from '../audit/audit.service';
import { ActorService } from '../auth/actor.service';
import { guarded } from '../common/prisma-errors';
import { PrismaService } from '../prisma/prisma.service';
import { balancesAtStartOf, marketplaceFeesOfDay, paymentsOfDay, readSettings, workOfDay, type Db } from './cash-ledger';

type Settings = Awaited<ReturnType<typeof readSettings>>;

export const today = (): string => bogotaDay(new Date());

/** Why a day cannot be closed (null = it can). */
async function closeBlock(db: Db, settings: Settings, day: string): Promise<string | null> {
  if (!settings.openingDate) return 'Primero escribe los saldos iniciales';
  if (day < settings.openingDate) return 'Ese día es anterior al inicio de los libros';
  if (day > today()) return 'Un día solo se cierra cuando ya llegó';
  const row = await db.cashDay.findUnique({ where: { day }, select: { status: true } });
  if (row?.status === 'CLOSED') return 'Ese día ya está cerrado';
  if (day > settings.openingDate) {
    const previous = await db.cashDay.findUnique({ where: { day: addDays(day, -1) }, select: { status: true } });
    if (previous?.status !== 'CLOSED') return `Cierra primero el día ${addDays(day, -1)}`;
  }
  return null;
}

/** A day can take movements while it is inside the books, not in the future and not closed. */
/**
 * A day of a CLOSED month cannot be reopened: its figures are part of the month's saved profit and payouts. The month is reopened
 * first (then the day). Returns the reason, or null.
 */
export async function closedMonthOf(db: Db, day: string): Promise<string | null> {
  const month = await db.monthClose.findUnique({ where: { month: day.slice(0, 7) }, select: { status: true } });
  return month?.status === 'CLOSED' ? `El ${day} es de un mes ya cerrado (${day.slice(0, 7)}): reabre primero el cierre de ese mes` : null;
}

/** `latest`: the last day that may be used (today; the month close may use tomorrow when it is closed on the month's last day). */
export async function assertEditableDay(db: Db, settings: Settings, day: string, latest: string = today()): Promise<void> {
  if (!settings.openingDate) throw new UnprocessableEntityException('Primero escribe los saldos iniciales');
  if (day < settings.openingDate) throw new UnprocessableEntityException('Ese día es anterior al inicio de los libros');
  if (day > latest) throw new UnprocessableEntityException('No se pueden registrar movimientos de un día que aún no llega');
  const row = await db.cashDay.findUnique({ where: { day }, select: { status: true } });
  if (row?.status === 'CLOSED') throw new UnprocessableEntityException('Ese día está cerrado. Reábrelo para corregirlo');
}

@Injectable()
export class CashService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly actor: ActorService,
  ) {}

  // ---------- Setup ----------

  /** The books start: the day and what each account holds. Only while nothing has been recorded yet. */
  async setup(input: CashSetupInput, ip?: string) {
    const userId = await this.actor.getId();
    if (input.openingDate > today()) throw new UnprocessableEntityException('La fecha de inicio no puede ser futura');
    await guarded(() =>
      this.prisma.$transaction(async (tx) => {
        const [closed, entries] = await Promise.all([tx.cashDay.count({ where: { status: 'CLOSED' } }), tx.cashEntry.count()]);
        if (closed > 0 || entries > 0) throw new UnprocessableEntityException('Ya hay cierres o movimientos: los saldos iniciales ya no se pueden cambiar');
        const ids = input.balances.map((b) => b.accountId);
        if ((await tx.paymentAccount.count({ where: { id: { in: ids } } })) !== ids.length) throw new UnprocessableEntityException('Alguna cuenta no existe');

        await tx.accountOpening.deleteMany({});
        await tx.accountOpening.createMany({ data: input.balances });
        await tx.cashSettings.upsert({
          where: { id: 'main' },
          update: { openingDate: input.openingDate, lunchAmount: input.lunchAmount },
          create: { id: 'main', openingDate: input.openingDate, lunchAmount: input.lunchAmount },
        });
        await this.audit.log({ entity: 'CashSetup', entityId: 'main', action: 'SETUP', userId, ip, changes: { ...input } }, tx);
      }),
    );
    return this.overview();
  }

  async updateSettings(input: CashSettingsUpdateInput, ip?: string) {
    const userId = await this.actor.getId();
    await this.prisma.$transaction(async (tx) => {
      const data = {
        ...(input.lunchAmount !== undefined && { lunchAmount: input.lunchAmount }),
        ...(input.investmentKeep !== undefined && { investmentKeep: input.investmentKeep }),
      };
      await tx.cashSettings.upsert({ where: { id: 'main' }, update: data, create: { id: 'main', ...data } });
      await this.audit.log({ entity: 'CashSetup', entityId: 'main', action: 'UPDATE', userId, ip, changes: { ...input } }, tx);
    });
    return this.overview();
  }

  // ---------- Reading ----------

  /** The screen's start: what the books say now, the descuadre acumulado and which days still need closing. */
  async overview() {
    const settings = await readSettings(this.prisma);
    const accounts = await this.prisma.paymentAccount.findMany({ orderBy: { sortOrder: 'asc' }, select: { id: true, name: true, kind: true, isActive: true } });
    if (!settings.openingDate) {
      return {
        configured: false as const,
        lunchAmount: settings.lunchAmount,
        investmentKeep: settings.investmentKeep,
        accounts: accounts.filter((a) => a.isActive),
      };
    }

    const balances = await balancesAtStartOf(this.prisma, settings.openingDate, addDays(today(), 1));
    const discrepancy = await this.prisma.cashEntry.groupBy({ by: ['accountId'], where: { type: 'DISCREPANCY', voidedAt: null }, _sum: { amount: true } });
    const byAccount = new Map(discrepancy.map((d) => [d.accountId, d._sum.amount ?? 0]));
    const lastClosed = await this.prisma.cashDay.findFirst({ where: { status: 'CLOSED' }, orderBy: { day: 'desc' }, select: { day: true } });
    const nextDay = lastClosed ? addDays(lastClosed.day, 1) : settings.openingDate;
    const recent = await this.prisma.cashEntry.findMany({
      where: { type: 'DISCREPANCY', voidedAt: null },
      orderBy: [{ day: 'desc' }, { createdAt: 'desc' }],
      take: 30,
      select: { id: true, day: true, amount: true, note: true, source: true, account: { select: { name: true } } },
    });

    return {
      configured: true as const,
      openingDate: settings.openingDate,
      lunchAmount: settings.lunchAmount,
      investmentKeep: settings.investmentKeep,
      accounts: accounts
        .filter((a) => a.isActive || (balances.get(a.id) ?? 0) !== 0)
        .map((a) => ({ ...a, balance: balances.get(a.id) ?? 0, discrepancy: byAccount.get(a.id) ?? 0 })),
      totalAsset: [...balances.values()].reduce((sum, v) => sum + v, 0),
      discrepancyTotal: [...byAccount.values()].reduce((sum, v) => sum + v, 0),
      lastClosedDay: lastClosed?.day ?? null,
      nextDay,
      pendingDays: nextDay <= today() ? daysBetween(nextDay, today()).length : 0,
      today: today(),
      recentDiscrepancies: recent.map((d) => ({ id: d.id, day: d.day, accountName: d.account.name, amount: d.amount, note: d.note, source: d.source })),
    };
  }

  async closes() {
    const rows = await this.prisma.cashDay.findMany({
      where: { status: 'CLOSED' },
      orderBy: { day: 'desc' },
      take: 120,
      select: { day: true, closedAt: true, totalAsset: true, discrepancy: true, reopenCount: true, closedBy: { select: { name: true } } },
    });
    return rows.map((r) => ({
      day: r.day,
      closedAt: r.closedAt?.toISOString() ?? null,
      closedBy: r.closedBy?.name ?? null,
      totalAsset: r.totalAsset ?? 0,
      discrepancy: r.discrepancy ?? 0,
      reopenCount: r.reopenCount,
    }));
  }

  /** Everything the close screen needs for one day (open: what the books say; closed: the saved snapshot). */
  async dayView(day: string) {
    const settings = await readSettings(this.prisma);
    const row = await this.prisma.cashDay.findUnique({
      where: { day },
      select: { status: true, closedAt: true, totalAsset: true, discrepancy: true, closedBy: { select: { name: true } }, lines: true },
    });
    const status = row?.status === 'CLOSED' ? ('CLOSED' as const) : ('OPEN' as const);
    const [accounts, entries, work, receivable, lastClosed] = await Promise.all([
      this.prisma.paymentAccount.findMany({ orderBy: { sortOrder: 'asc' }, select: { id: true, name: true, kind: true, isActive: true } }),
      this.prisma.cashEntry.findMany({
        where: { day, voidedAt: null },
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          type: true,
          accountId: true,
          amount: true,
          note: true,
          groupId: true,
          source: true,
          createdAt: true,
          account: { select: { name: true } },
          createdBy: { select: { name: true } },
        },
      }),
      workOfDay(this.prisma, day),
      this.prisma.sale.aggregate({ where: { status: 'OPEN' }, _count: true, _sum: { total: true, paidTotal: true } }),
      this.prisma.cashDay.findFirst({ where: { status: 'CLOSED' }, orderBy: { day: 'desc' }, select: { day: true } }),
    ]);

    const inBooks = settings.openingDate !== null && day >= settings.openingDate;
    const before = inBooks ? await balancesAtStartOf(this.prisma, settings.openingDate as string, day) : new Map<string, number>();
    const salesIn = inBooks ? await paymentsOfDay(this.prisma, day) : new Map<string, number>();
    const manual = entries.filter((e) => e.source === 'MANUAL');
    const lines = new Map((row?.lines ?? []).map((l) => [l.accountId, l]));

    const rows = accounts
      .map((account) => {
        const mine = manual.filter((e) => e.accountId === account.id);
        const line = lines.get(account.id);
        return {
          id: account.id,
          name: account.name,
          kind: account.kind,
          isActive: account.isActive,
          openingBalance: line?.openingBalance ?? before.get(account.id) ?? 0,
          salesIn: line?.salesIn ?? salesIn.get(account.id) ?? 0,
          manualIn: mine.filter((e) => e.amount > 0).reduce((sum, e) => sum + e.amount, 0),
          manualOut: mine.filter((e) => e.amount < 0).reduce((sum, e) => sum - e.amount, 0),
          snapshot: line ? { otherIn: line.otherIn, out: line.out, expected: line.expected, counted: line.counted, difference: line.difference } : null,
        };
      })
      .filter((a) => a.isActive || a.openingBalance !== 0 || a.salesIn !== 0 || a.manualIn !== 0 || a.manualOut !== 0 || a.snapshot !== null);

    const blockedReason = await closeBlock(this.prisma, settings, day);
    return {
      day,
      status,
      isSaturday: isSaturday(day),
      lunchAmount: settings.lunchAmount,
      canClose: blockedReason === null,
      blockedReason,
      // Only the last closed day can be reopened (a correction goes backwards one day at a time).
      canReopen: status === 'CLOSED' && lastClosed?.day === day && (await closedMonthOf(this.prisma, day)) === null,
      reopenBlockedByMonth: status === 'CLOSED' ? await closedMonthOf(this.prisma, day) : null,
      accounts: rows,
      entries: entries.map((e) => ({
        id: e.id,
        type: e.type,
        accountId: e.accountId,
        accountName: e.account.name,
        amount: e.amount,
        note: e.note,
        groupId: e.groupId,
        source: e.source,
        createdBy: e.createdBy.name,
        createdAt: e.createdAt.toISOString(),
      })),
      sales: work.sales,
      marketplaceFees: await marketplaceFeesOfDay(this.prisma, day),
      // Pending only while the day is open: once closed, they are in the entries.
      mechanics: status === 'OPEN' ? work.mechanics : [],
      refunds: status === 'OPEN' ? work.refunds : [],
      receivable: { count: receivable._count, balance: (receivable._sum.total ?? 0) - (receivable._sum.paidTotal ?? 0) },
      closed:
        status === 'CLOSED' && row
          ? {
              closedAt: row.closedAt?.toISOString() ?? null,
              closedBy: row.closedBy?.name ?? null,
              totalAsset: row.totalAsset ?? 0,
              discrepancy: row.discrepancy ?? 0,
            }
          : null,
    };
  }

  // ---------- Movements typed by hand ----------

  async createEntry(input: CashEntryCreateInput, ip?: string) {
    const userId = await this.actor.getId();
    await guarded(() =>
      this.prisma.$transaction(async (tx) => {
        await assertEditableDay(tx, await readSettings(tx), input.day);
        // A gasto always comes out of the cash.
        const account =
          input.type === 'EXPENSE'
            ? await tx.paymentAccount.findFirst({ where: { kind: 'CASH', isActive: true }, select: { id: true } })
            : await tx.paymentAccount.findFirst({ where: { id: input.accountId, isActive: true }, select: { id: true } });
        if (!account)
          throw new UnprocessableEntityException(input.type === 'EXPENSE' ? 'No hay una cuenta de efectivo activa' : 'La cuenta no existe o está desactivada');

        const amount = input.type === 'DISCREPANCY' ? input.amount : -input.amount;
        const created = await tx.cashEntry.create({
          data: { day: input.day, type: input.type, accountId: account.id, amount, note: input.note, source: 'MANUAL', createdById: userId },
          select: { id: true },
        });
        await this.audit.log(
          {
            entity: 'CashEntry',
            entityId: created.id,
            action: 'CREATE',
            userId,
            ip,
            changes: { day: input.day, type: input.type, amount, accountId: account.id, note: input.note },
          },
          tx,
        );
      }),
    );
    return this.dayView(input.day);
  }

  /** Money moved between two accounts (e.g. Mercado Libre → Cuenta Juan, or cash deposited): two legs that net to zero. */
  async createTransfer(input: CashTransferInput, ip?: string) {
    const userId = await this.actor.getId();
    await guarded(() =>
      this.prisma.$transaction(async (tx) => {
        await assertEditableDay(tx, await readSettings(tx), input.day);
        const found = await tx.paymentAccount.findMany({
          where: { id: { in: [input.fromAccountId, input.toAccountId] }, isActive: true },
          select: { id: true, name: true },
        });
        if (found.length !== 2) throw new UnprocessableEntityException('Alguna cuenta no existe o está desactivada');
        const name = (id: string) => found.find((a) => a.id === id)?.name ?? '';
        const groupId = randomUUID();
        const note = input.note ?? `Traslado de ${name(input.fromAccountId)} a ${name(input.toAccountId)}`;
        const base = { day: input.day, type: 'TRANSFER', note, groupId, source: 'MANUAL', createdById: userId };
        await tx.cashEntry.createMany({
          data: [
            { ...base, accountId: input.fromAccountId, amount: -input.amount },
            { ...base, accountId: input.toAccountId, amount: input.amount },
          ],
        });
        await this.audit.log({ entity: 'CashEntry', entityId: groupId, action: 'TRANSFER', userId, ip, changes: { ...input } }, tx);
      }),
    );
    return this.dayView(input.day);
  }

  /** Undoes a movement typed by hand (both legs of a transfer). The record stays, marked as voided. */
  async voidEntry(id: string, reason: string, ip?: string) {
    const userId = await this.actor.getId();
    const day = await guarded(() =>
      this.prisma.$transaction(async (tx) => {
        const entry = await tx.cashEntry.findUnique({ where: { id }, select: { day: true, groupId: true, source: true, voidedAt: true, type: true } });
        if (!entry) throw new NotFoundException('Movimiento no encontrado');
        if (entry.voidedAt) throw new UnprocessableEntityException('Ese movimiento ya estaba anulado');
        if (entry.type === 'BILL_PAYMENT') throw new UnprocessableEntityException('Un pago de factura se anula desde Cuentas por pagar');
        if (entry.source !== 'MANUAL') throw new UnprocessableEntityException('Este movimiento lo hizo el cierre del día: reabre el día para corregirlo');
        await assertEditableDay(tx, await readSettings(tx), entry.day);
        await tx.cashEntry.updateMany({
          where: entry.groupId ? { groupId: entry.groupId, voidedAt: null } : { id },
          data: { voidedAt: new Date(), voidedById: userId, voidReason: reason },
        });
        await this.audit.log({ entity: 'CashEntry', entityId: entry.groupId ?? id, action: 'VOID', userId, ip, changes: { reason, type: entry.type } }, tx);
        return entry.day;
      }),
    );
    return this.dayView(day);
  }

  // ---------- Closing and reopening ----------

  /**
   * Closes the day (one transaction): makes the automatic movements (the mechanic's pay, lunch, refunds), compares what the books
   * expect with what was counted, records each difference as a discrepancy so the books equal the count, and saves the snapshot.
   */
  async closeDay(day: string, input: CashCloseInput, ip?: string) {
    const userId = await this.actor.getId();
    await guarded(
      () =>
        this.prisma.$transaction(async (tx) => {
          const settings = await readSettings(tx);
          const blocked = await closeBlock(tx, settings, day);
          if (blocked) throw new UnprocessableEntityException(blocked);
          if (input.lunchMechanic && !isSaturday(day)) throw new UnprocessableEntityException('El almuerzo del mecánico solo se paga los sábados');

          const accounts = await tx.paymentAccount.findMany({ select: { id: true, kind: true, isActive: true } });
          const cash = accounts.find((a) => a.kind === 'CASH' && a.isActive);
          if (!cash) throw new UnprocessableEntityException('No hay una cuenta de efectivo activa');
          const active = new Map(accounts.map((a) => [a.id, a.isActive]));

          const before = await balancesAtStartOf(tx, settings.openingDate as string, day);
          const salesIn = await paymentsOfDay(tx, day);
          const work = await workOfDay(tx, day);

          const given = new Map(input.refunds.map((r) => [r.saleId, r.accountId]));
          const complete = given.size === input.refunds.length && given.size === work.refunds.length && work.refunds.every((r) => given.has(r.saleId));
          if (!complete) throw new UnprocessableEntityException('Hay devoluciones pendientes: elige de qué cuenta sale cada una');
          if ([...given.values()].some((accountId) => active.get(accountId) !== true))
            throw new UnprocessableEntityException('Alguna cuenta de las devoluciones no existe o está desactivada');

          const auto: Prisma.CashEntryCreateManyInput[] = [];
          const base = { day, source: 'CLOSE', createdById: userId };
          for (const m of work.mechanics) {
            auto.push({
              ...base,
              type: 'MECHANIC_PAY',
              accountId: cash.id,
              amount: -m.amount,
              mechanicId: m.mechanicId,
              note: `Pago a ${m.name} (${m.salesCount} ${m.salesCount === 1 ? 'venta' : 'ventas'} con mano de obra)`,
            });
          }
          if (settings.lunchAmount > 0) {
            if (input.lunchSeller) auto.push({ ...base, type: 'LUNCH', accountId: cash.id, amount: -settings.lunchAmount, note: 'Almuerzo del vendedor' });
            if (input.lunchMechanic)
              auto.push({ ...base, type: 'LUNCH', accountId: cash.id, amount: -settings.lunchAmount, note: 'Almuerzo del mecánico (sábado)' });
          }
          for (const refund of work.refunds) {
            auto.push({
              ...base,
              type: 'REFUND',
              accountId: given.get(refund.saleId) as string,
              amount: -refund.amount,
              saleId: refund.saleId,
              note: `Devolución al cliente de ${refund.code}`,
            });
          }
          if (auto.length > 0) await tx.cashEntry.createMany({ data: auto });

          // The day's other movements (typed by hand + the automatic ones just made), per account.
          const entries = await tx.cashEntry.findMany({ where: { day, voidedAt: null }, select: { accountId: true, amount: true } });
          const otherIn = new Map<string, number>();
          const out = new Map<string, number>();
          for (const e of entries) {
            const target = e.amount > 0 ? otherIn : out;
            target.set(e.accountId, (target.get(e.accountId) ?? 0) + Math.abs(e.amount));
          }

          const counted = new Map(input.counted.map((c) => [c.accountId, c.amount]));
          if ([...counted.keys()].some((id) => !active.has(id))) throw new UnprocessableEntityException('Alguna cuenta contada no existe');
          const lines = accounts
            .filter((a) => a.isActive || (before.get(a.id) ?? 0) !== 0 || (salesIn.get(a.id) ?? 0) !== 0 || otherIn.has(a.id) || out.has(a.id))
            .map((a) => {
              const flow = { openingBalance: before.get(a.id) ?? 0, salesIn: salesIn.get(a.id) ?? 0, otherIn: otherIn.get(a.id) ?? 0, out: out.get(a.id) ?? 0 };
              return { accountId: a.id, ...flow, expected: expectedBalance(flow) };
            });
          const missing = lines.filter((l) => !counted.has(l.accountId));
          if (missing.length > 0) throw new UnprocessableEntityException('Escribe lo contado en todas las cuentas');

          const closedLines = lines.map((l) => ({
            ...l,
            day,
            counted: counted.get(l.accountId) as number,
            difference: (counted.get(l.accountId) as number) - l.expected,
          }));
          const differences = closedLines.filter((l) => l.difference !== 0);
          if (differences.length > 0) {
            await tx.cashEntry.createMany({
              data: differences.map((l) => ({
                ...base,
                type: 'DISCREPANCY',
                accountId: l.accountId,
                amount: l.difference,
                note: 'Descuadre del cierre del día',
              })),
            });
          }

          const totalAsset = closedLines.reduce((sum, l) => sum + l.counted, 0);
          const discrepancy = closedLines.reduce((sum, l) => sum + l.difference, 0);
          await tx.cashDay.upsert({
            where: { day },
            update: { status: 'CLOSED', closedAt: new Date(), closedById: userId, totalAsset, discrepancy },
            create: { day, status: 'CLOSED', closedAt: new Date(), closedById: userId, totalAsset, discrepancy },
          });
          await tx.cashCloseLine.createMany({ data: closedLines });
          await this.audit.log(
            { entity: 'CashDay', entityId: day, action: 'CLOSE', userId, ip, changes: { totalAsset, discrepancy, lines: closedLines.length } },
            tx,
          );
        }),
      'Se cerró otro día al mismo tiempo. Intenta de nuevo.',
    );
    return this.dayView(day);
  }

  /** Only the last closed day can be reopened. What closing made (pay, lunch, refunds, discrepancy) is voided and made again when it is closed. */
  async reopenDay(day: string, reason: string, ip?: string) {
    const userId = await this.actor.getId();
    await guarded(() =>
      this.prisma.$transaction(async (tx) => {
        const blockedByMonth = await closedMonthOf(tx, day);
        if (blockedByMonth) throw new UnprocessableEntityException(blockedByMonth);
        const last = await tx.cashDay.findFirst({ where: { status: 'CLOSED' }, orderBy: { day: 'desc' }, include: { lines: true } });
        if (!last) throw new UnprocessableEntityException('No hay días cerrados');
        if (last.day !== day)
          throw new UnprocessableEntityException(day < last.day ? `Para reabrir el ${day}, reabre primero el ${last.day}` : 'Ese día no está cerrado');

        await tx.cashEntry.updateMany({
          where: { day, source: 'CLOSE', voidedAt: null },
          data: { voidedAt: new Date(), voidedById: userId, voidReason: `Cierre reabierto: ${reason}` },
        });
        await tx.cashCloseLine.deleteMany({ where: { day } });
        await tx.cashDay.update({
          where: { day },
          data: { status: 'OPEN', closedAt: null, closedById: null, totalAsset: null, discrepancy: null, reopenCount: { increment: 1 } },
        });
        await this.audit.log(
          {
            entity: 'CashDay',
            entityId: day,
            action: 'REOPEN',
            userId,
            ip,
            changes: { reason, previous: { totalAsset: last.totalAsset, discrepancy: last.discrepancy, lines: last.lines } },
          },
          tx,
        );
      }),
    );
    return this.dayView(day);
  }
}
