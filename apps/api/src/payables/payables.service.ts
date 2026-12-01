import { ConflictException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  PAYABLE_ALERT_DAYS,
  addDays,
  buildSearchText,
  coverage,
  daysUntil,
  dueDateOf,
  nextMonth,
  normalizeKey,
  searchTerms,
  type AccountKind,
  type GenerateRecurringInput,
  type Payable,
  type PayableAlerts,
  type PayableCreateInput,
  type PayableDetail,
  type PayableKind,
  type PayableListQuery,
  type PayablesList,
  type PayablePayInput,
  type PayableStatus,
  type PayableUpdateInput,
  type RecurringCreateInput,
  type RecurringUpdateInput,
  type RecurringBillRow,
  type RecurringKind,
} from '@maxi/shared';
import { AuditService } from '../audit/audit.service';
import { ActorService } from '../auth/actor.service';
import { assertEditableDay, today } from '../cash/cash.service';
import { assertFunds, balancesAtStartOf, readSettings } from '../cash/cash-ledger';
import { endOfDay, startOfDay } from '../common/day-range';
import { guarded } from '../common/prisma-errors';
import { PrismaService } from '../prisma/prisma.service';
import { withoutEstimateMark } from '../purchasing/receipt-debt';

/** La fecha de la factura de un proveedor no puede ser futura. */
function assertInvoiceDate(invoiceDate: string | null | undefined): void {
  if (invoiceDate && invoiceDate > today()) throw new UnprocessableEntityException('La fecha de la factura no puede ser futura');
}

const PAYABLE_SELECT = {
  id: true,
  kind: true,
  description: true,
  reference: true,
  supplierId: true,
  purchaseOrderId: true,
  period: true,
  amount: true,
  paidTotal: true,
  dueDate: true,
  invoiceDate: true,
  status: true,
  createdAt: true,
  voidedAt: true,
  voidReason: true,
  supplier: { select: { id: true, name: true } },
} satisfies Prisma.PayableSelect;

type PayableRow = Prisma.PayableGetPayload<{ select: typeof PAYABLE_SELECT }>;

const serialize = (row: PayableRow): Payable => ({
  id: row.id,
  kind: row.kind as PayableKind,
  description: row.description,
  reference: row.reference,
  supplier: row.supplier,
  purchaseOrderId: row.purchaseOrderId,
  period: row.period,
  amount: row.amount,
  paidTotal: row.paidTotal,
  balance: row.amount - row.paidTotal,
  dueDate: row.dueDate,
  invoiceDate: row.invoiceDate,
  status: row.status as PayableStatus,
  createdAt: row.createdAt.toISOString(),
  voidedAt: row.voidedAt?.toISOString() ?? null,
  voidReason: row.voidReason,
});

@Injectable()
export class PayablesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly actor: ActorService,
  ) {}

  // ---------- Consulta ----------

  /**
   * Las facturas (filtradas) más la foto de lo que se puede pagar: la plata que tienen los libros ahora, lo que se debe, lo vencido
   * y a qué facturas alcanza esa plata (primero la que vence antes). `soldCostThisMonth` es el costo de lo vendido este mes: la
   * plata destinada a pagar las facturas de los proveedores.
   */
  async list(query: PayableListQuery): Promise<PayablesList> {
    await this.ensureCurrentMonth();
    const terms = searchTerms(query.q ?? '');
    const where: Prisma.PayableWhereInput = {
      ...(query.status !== 'ALL' && { status: query.status }),
      ...(terms.length > 0 && {
        AND: terms.map((term) => ({
          OR: [{ description: { contains: term.toUpperCase() } }, { reference: { contains: term } }, { supplier: { nameKey: { contains: term } } }],
        })),
      }),
    };
    const [rows, open, settings] = await Promise.all([
      this.prisma.payable.findMany({ where, orderBy: [{ dueDate: 'asc' }, { createdAt: 'desc' }], select: PAYABLE_SELECT }),
      this.prisma.payable.findMany({ where: { status: 'OPEN' }, select: { id: true, amount: true, paidTotal: true, dueDate: true } }),
      readSettings(this.prisma),
    ]);

    const todayKey = today();
    const balances = settings.openingDate ? await balancesAtStartOf(this.prisma, settings.openingDate, addDays(todayKey, 1)) : null;
    const available = balances ? [...balances.values()].reduce((sum, v) => sum + v, 0) : null;
    const reach =
      available === null
        ? null
        : coverage(
            open.map((b) => ({ id: b.id, balance: b.amount - b.paidTotal, dueDate: b.dueDate })),
            available,
          );

    const openBalance = (b: { amount: number; paidTotal: number }) => b.amount - b.paidTotal;
    const sum = (items: typeof open) => items.reduce((total, b) => total + openBalance(b), 0);
    const accounts = await this.prisma.paymentAccount.findMany({
      where: { isActive: true },
      orderBy: { sortOrder: 'asc' },
      select: { id: true, name: true, kind: true },
    });

    return {
      today: todayKey,
      items: rows.map((row) => ({ ...serialize(row), daysToDue: daysUntil(row.dueDate, todayKey), reach: reach?.get(row.id) ?? null })),
      summary: {
        openCount: open.length,
        openTotal: sum(open),
        overdueTotal: sum(open.filter((b) => b.dueDate !== null && b.dueDate < todayKey)),
        soonTotal: sum(open.filter((b) => b.dueDate !== null && b.dueDate >= todayKey && (daysUntil(b.dueDate, todayKey) ?? 99) <= 7)),
        available,
        soldCostThisMonth: await this.soldCostOfMonth(todayKey.slice(0, 7)),
      },
      accounts: accounts.map((a) => ({ ...a, kind: a.kind as AccountKind, balance: balances?.get(a.id) ?? 0 })),
    };
  }

  async detail(id: string): Promise<PayableDetail> {
    const row = await this.prisma.payable.findUnique({ where: { id }, select: PAYABLE_SELECT });
    if (!row) throw new NotFoundException('Factura no encontrada');
    const payments = await this.prisma.cashEntry.findMany({
      where: { payableId: id, type: 'BILL_PAYMENT', voidedAt: null },
      orderBy: { createdAt: 'asc' },
      select: { id: true, day: true, amount: true, note: true, account: { select: { name: true } }, createdBy: { select: { name: true } } },
    });
    return {
      ...serialize(row),
      payments: payments.map((p) => ({ id: p.id, day: p.day, amount: -p.amount, note: p.note, account: p.account.name, user: p.createdBy.name })),
    };
  }

  /** El costo (con IVA) de los repuestos vendidos en un mes, sin las ventas anuladas. */
  private async soldCostOfMonth(month: string): Promise<number> {
    const last = addDays(`${nextMonth(month)}-01`, -1);
    const lines = await this.prisma.saleLine.findMany({
      where: {
        type: 'PRODUCT',
        unitCost: { not: null },
        sale: { status: { not: 'VOID' }, createdAt: { gte: startOfDay(`${month}-01`), lte: endOfDay(last) } },
      },
      select: { unitCost: true, quantity: true },
    });
    return lines.reduce((sum, l) => sum + (l.unitCost ?? 0) * l.quantity, 0);
  }

  // ---------- Facturas ----------

  async create(input: PayableCreateInput, ip?: string) {
    const userId = await this.actor.getId();
    const created = await guarded(() =>
      this.prisma.$transaction(async (tx) => {
        if (input.supplierId) {
          const supplier = await tx.supplier.findUnique({ where: { id: input.supplierId }, select: { isActive: true } });
          if (!supplier?.isActive) throw new UnprocessableEntityException('El proveedor no existe o está inactivo');
        }
        assertInvoiceDate(input.invoiceDate);
        if (input.purchaseOrderId) {
          const order = await tx.purchaseOrder.findUnique({ where: { id: input.purchaseOrderId }, select: { supplierId: true } });
          if (!order || order.supplierId !== input.supplierId) throw new UnprocessableEntityException('El pedido no existe o no es de ese proveedor');
        }
        const row = await tx.payable.create({
          data: {
            kind: input.kind,
            description: input.description,
            reference: input.reference,
            supplierId: input.supplierId,
            purchaseOrderId: input.purchaseOrderId,
            amount: input.amount,
            dueDate: input.dueDate,
            invoiceDate: input.invoiceDate,
            status: 'OPEN',
            createdById: userId,
          },
          select: { id: true },
        });
        await this.audit.log(
          {
            entity: 'Payable',
            entityId: row.id,
            action: 'CREATE',
            userId,
            ip,
            changes: { kind: input.kind, amount: input.amount, description: input.description },
          },
          tx,
        );
        return row;
      }),
    );
    return this.detail(created.id);
  }

  async update(id: string, input: PayableUpdateInput, ip?: string) {
    const userId = await this.actor.getId();
    await guarded(() =>
      this.prisma.$transaction(async (tx) => {
        const row = await tx.payable.findUnique({ where: { id }, select: { status: true, paidTotal: true, amount: true, kind: true } });
        if (!row) throw new NotFoundException('Factura no encontrada');
        if (row.status === 'VOID') throw new UnprocessableEntityException('La factura está anulada');
        if (input.invoiceDate && row.kind !== 'SUPPLIER_INVOICE')
          throw new UnprocessableEntityException('Solo las facturas de proveedor llevan fecha de factura');
        assertInvoiceDate(input.invoiceDate);
        const amount = input.amount ?? row.amount;
        if (amount < row.paidTotal) throw new UnprocessableEntityException('El valor no puede ser menor a lo que ya se pagó');
        await tx.payable.update({
          where: { id },
          data: {
            ...(input.description !== undefined && { description: input.description }),
            ...(input.reference !== undefined && { reference: input.reference }),
            ...(input.dueDate !== undefined && { dueDate: input.dueDate }),
            ...(input.invoiceDate !== undefined && { invoiceDate: input.invoiceDate }),
            amount,
            status: amount === row.paidTotal ? 'PAID' : 'OPEN',
          },
        });
        await this.audit.log({ entity: 'Payable', entityId: id, action: 'UPDATE', userId, ip, changes: { ...input } }, tx);
      }),
    );
    return this.detail(id);
  }

  /** Paga (todo o parte de) una factura. La plata sale de la cuenta elegida, en un día que siga abierto. */
  async pay(id: string, input: PayablePayInput, ip?: string) {
    const userId = await this.actor.getId();
    await guarded(
      () =>
        this.prisma.$transaction(async (tx) => {
          const row = await tx.payable.findUnique({ where: { id }, select: { status: true, amount: true, paidTotal: true, description: true, kind: true } });
          if (!row) throw new NotFoundException('Factura no encontrada');
          if (row.status !== 'OPEN') throw new UnprocessableEntityException(row.status === 'PAID' ? 'La factura ya está pagada' : 'La factura está anulada');
          if (input.invoiceDate && row.kind !== 'SUPPLIER_INVOICE')
            throw new UnprocessableEntityException('Solo las facturas de proveedor llevan fecha de factura');
          assertInvoiceDate(input.invoiceDate);
          const balance = row.amount - row.paidTotal;
          if (!input.settle && input.amount > balance) {
            throw new UnprocessableEntityException(
              'El pago supera lo que falta por pagar. Si el valor real cambió, marca «Con este pago la factura queda saldada».',
            );
          }

          const account = await tx.paymentAccount.findFirst({ where: { id: input.accountId, isActive: true }, select: { id: true } });
          if (!account) throw new UnprocessableEntityException('La cuenta no existe o está desactivada');
          const day = input.day ?? today();
          const openingDate = await assertEditableDay(tx, await readSettings(tx), day);
          await assertFunds(tx, openingDate, day, new Map([[account.id, input.amount]]));

          const paidTotal = row.paidTotal + input.amount;
          // Saldar: el valor real de la factura es lo pagado (el estimado queda en la auditoría).
          const finalAmount = input.settle ? paidTotal : row.amount;
          const updated = await tx.payable.updateMany({
            where: { id, status: 'OPEN', paidTotal: row.paidTotal },
            data: {
              paidTotal,
              status: paidTotal === finalAmount ? 'PAID' : 'OPEN',
              ...(input.settle && { amount: finalAmount, description: withoutEstimateMark(row.description) }),
              ...(input.invoiceDate && { invoiceDate: input.invoiceDate }),
            },
          });
          if (updated.count !== 1) throw new ConflictException('La factura cambió mientras se registraba el pago. Intenta de nuevo.');
          const entry = await tx.cashEntry.create({
            data: {
              day,
              type: 'BILL_PAYMENT',
              accountId: account.id,
              amount: -input.amount,
              note: input.note ?? `Pago de ${row.description}`,
              source: 'MANUAL',
              payableId: id,
              createdById: userId,
            },
            select: { id: true },
          });
          await this.audit.log(
            {
              entity: 'Payable',
              entityId: id,
              action: 'PAYMENT',
              userId,
              ip,
              changes: {
                entryId: entry.id,
                amount: input.amount,
                accountId: account.id,
                day,
                settled: input.settle === true,
                ...(input.settle && { estimatedAmount: row.amount, finalAmount }),
                balanceAfter: finalAmount - paidTotal,
              },
            },
            tx,
          );
        }),
      'No se pudo registrar el pago. Intenta de nuevo.',
    );
    return this.detail(id);
  }

  /** Deshace un pago (solo mientras su día esté abierto): la plata vuelve a la cuenta y la factura la vuelve a deber. */
  async voidPayment(entryId: string, reason: string, ip?: string) {
    const userId = await this.actor.getId();
    const payableId = await guarded(() =>
      this.prisma.$transaction(async (tx) => {
        const entry = await tx.cashEntry.findUnique({
          where: { id: entryId },
          select: { type: true, day: true, amount: true, payableId: true, voidedAt: true },
        });
        if (!entry || entry.type !== 'BILL_PAYMENT' || !entry.payableId) throw new NotFoundException('Pago no encontrado');
        if (entry.voidedAt) throw new UnprocessableEntityException('Ese pago ya estaba anulado');
        await assertEditableDay(tx, await readSettings(tx), entry.day);
        const payable = await tx.payable.findUniqueOrThrow({ where: { id: entry.payableId }, select: { paidTotal: true, status: true } });
        await tx.cashEntry.update({ where: { id: entryId }, data: { voidedAt: new Date(), voidedById: userId, voidReason: reason } });
        await tx.payable.update({
          where: { id: entry.payableId },
          data: { paidTotal: payable.paidTotal + entry.amount, status: payable.status === 'VOID' ? 'VOID' : 'OPEN' },
        });
        await this.audit.log(
          { entity: 'Payable', entityId: entry.payableId, action: 'VOID_PAYMENT', userId, ip, changes: { entryId, reason, amount: -entry.amount } },
          tx,
        );
        return entry.payableId;
      }),
    );
    return this.detail(payableId);
  }

  /** Una factura hecha por error. No debe tener pagos (primero se deshacen). El registro queda. */
  async voidPayable(id: string, reason: string, ip?: string) {
    const userId = await this.actor.getId();
    await guarded(() =>
      this.prisma.$transaction(async (tx) => {
        const row = await tx.payable.findUnique({ where: { id }, select: { status: true, paidTotal: true } });
        if (!row) throw new NotFoundException('Factura no encontrada');
        if (row.status === 'VOID') throw new UnprocessableEntityException('La factura ya estaba anulada');
        if (row.paidTotal > 0) throw new UnprocessableEntityException('La factura tiene pagos: anúlalos primero');
        await tx.payable.update({ where: { id }, data: { status: 'VOID', voidedAt: new Date(), voidReason: reason } });
        await this.audit.log({ entity: 'Payable', entityId: id, action: 'VOID', userId, ip, changes: { reason } }, tx);
      }),
    );
    return this.detail(id);
  }

  // ---------- Facturas fijas del mes (arriendo, servicios…) ----------

  async listRecurring(): Promise<RecurringBillRow[]> {
    const rows = await this.prisma.recurringBill.findMany({
      orderBy: [{ isActive: 'desc' }, { dueDay: 'asc' }, { name: 'asc' }],
      select: { id: true, name: true, kind: true, amount: true, dueDay: true, isActive: true },
    });
    return rows.map((row) => ({ ...row, kind: row.kind as RecurringKind }));
  }

  async createRecurring(input: RecurringCreateInput, ip?: string) {
    const userId = await this.actor.getId();
    return guarded(
      () =>
        this.prisma.$transaction(async (tx) => {
          const row = await tx.recurringBill.create({
            data: { name: input.name, nameKey: normalizeKey(input.name), kind: input.kind, amount: input.amount, dueDay: input.dueDay },
            select: { id: true, name: true, kind: true, amount: true, dueDay: true, isActive: true },
          });
          await this.audit.log({ entity: 'RecurringBill', entityId: row.id, action: 'CREATE', userId, ip, changes: { ...input } }, tx);
          return row;
        }),
      'Ya existe una factura fija con ese nombre',
    );
  }

  async updateRecurring(id: string, input: RecurringUpdateInput, ip?: string) {
    const userId = await this.actor.getId();
    return guarded(
      () =>
        this.prisma.$transaction(async (tx) => {
          if (!(await tx.recurringBill.findUnique({ where: { id }, select: { id: true } }))) throw new NotFoundException('Factura fija no encontrada');
          const row = await tx.recurringBill.update({
            where: { id },
            data: {
              ...(input.name && { name: input.name, nameKey: normalizeKey(input.name) }),
              ...(input.kind && { kind: input.kind }),
              ...(input.amount && { amount: input.amount }),
              ...(input.dueDay && { dueDay: input.dueDay }),
              ...(input.isActive !== undefined && { isActive: input.isActive }),
            },
            select: { id: true, name: true, kind: true, amount: true, dueDay: true, isActive: true },
          });
          await this.audit.log({ entity: 'RecurringBill', entityId: id, action: 'UPDATE', userId, ip, changes: { ...input } }, tx);
          return row;
        }),
      'Ya existe una factura fija con ese nombre',
    );
  }

  /** Crea las facturas del mes con las facturas fijas activas (las que ya existen para ese mes se saltan). */
  async generateRecurring(input: GenerateRecurringInput, ip?: string) {
    const userId = await this.actor.getId();
    const created = await guarded(() => this.generateFor(input.month, userId, ip, false));
    return { month: input.month, created };
  }

  /**
   * Deshace «generar» de un mes hecho por error: sus facturas fijas SIN pagos se anulan y se libera su lugar del mes (para poder
   * generarlas de nuevo después). No sirve para el mes actual: esas facturas se crean solas.
   */
  async undoRecurring(input: GenerateRecurringInput, ip?: string) {
    if (input.month === today().slice(0, 7)) {
      throw new UnprocessableEntityException('Las facturas del mes actual se crean solas. Si una no aplica, anúlala desde «Por pagar».');
    }
    const userId = await this.actor.getId();
    return guarded(() =>
      this.prisma.$transaction(async (tx) => {
        const rows = await tx.payable.findMany({
          where: { period: input.month, recurringId: { not: null }, status: 'OPEN' },
          select: { id: true, paidTotal: true },
        });
        const free = rows.filter((r) => r.paidTotal === 0);
        if (free.length > 0) {
          await tx.payable.updateMany({
            where: { id: { in: free.map((r) => r.id) } },
            data: { status: 'VOID', voidedAt: new Date(), voidReason: `Generada por error (${input.month})`, period: null },
          });
        }
        const withPayments = rows.length - free.length;
        await this.audit.log(
          { entity: 'Payable', entityId: input.month, action: 'UNDO_GENERATE', userId, ip, changes: { month: input.month, voided: free.length, withPayments } },
          tx,
        );
        return { month: input.month, voided: free.length, withPayments };
      }),
    );
  }

  /**
   * Facturas fijas AUTOMÁTICAS: la primera vez que un administrador usa la app en el mes (la lista de facturas o el aviso del
   * menú) se crean las facturas de los pagos fijos de ese mes, firmadas por esa persona. Nunca dos veces (únicas por mes).
   */
  private async ensureCurrentMonth(): Promise<void> {
    const month = today().slice(0, 7);
    const pending = await this.prisma.recurringBill.count({ where: { isActive: true, NOT: { id: { in: await this.madeFor(month) } } } });
    if (pending === 0) return;
    try {
      await this.generateFor(month, await this.actor.getId(), undefined, true);
    } catch (error) {
      // Dos pantallas abiertas al mismo tiempo: la otra ya las creó (el índice único rechazó la copia).
      if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) throw error;
    }
  }

  private async madeFor(month: string): Promise<string[]> {
    const rows = await this.prisma.payable.findMany({ where: { period: month, recurringId: { not: null } }, select: { recurringId: true } });
    return rows.flatMap((r) => (r.recurringId ? [r.recurringId] : []));
  }

  /** Facturas vencidas o que vencen en los próximos días: el menú avisa antes de la fecha límite. */
  async alerts(): Promise<PayableAlerts> {
    await this.ensureCurrentMonth();
    const todayKey = today();
    const limit = addDays(todayKey, PAYABLE_ALERT_DAYS);
    const rows = await this.prisma.payable.findMany({
      where: { status: 'OPEN', dueDate: { not: null, lte: limit } },
      orderBy: { dueDate: 'asc' },
      select: { id: true, description: true, dueDate: true, amount: true, paidTotal: true },
    });
    const items = rows.map((r) => ({
      id: r.id,
      description: r.description,
      dueDate: r.dueDate,
      balance: r.amount - r.paidTotal,
      daysToDue: daysUntil(r.dueDate, todayKey),
    }));
    return {
      overdue: items.filter((i) => (i.daysToDue ?? 0) < 0).length,
      dueSoon: items.filter((i) => (i.daysToDue ?? 0) >= 0).length,
      days: PAYABLE_ALERT_DAYS,
      items,
    };
  }

  private async generateFor(month: string, userId: string, ip: string | undefined, automatic: boolean): Promise<number> {
    const input = { month };
    return this.prisma.$transaction(async (tx) => {
      const templates = await tx.recurringBill.findMany({ where: { isActive: true } });
      const existing = await tx.payable.findMany({
        where: { period: input.month, recurringId: { in: templates.map((t) => t.id) } },
        select: { recurringId: true },
      });
      const done = new Set(existing.map((e) => e.recurringId));
      const missing = templates.filter((t) => !done.has(t.id));
      if (missing.length > 0) {
        await tx.payable.createMany({
          data: missing.map((t) => ({
            kind: t.kind,
            description: buildSearchText([t.name, input.month]).toUpperCase(),
            amount: t.amount,
            dueDate: dueDateOf(input.month, t.dueDay),
            recurringId: t.id,
            period: input.month,
            status: 'OPEN',
            createdById: userId,
          })),
        });
      }
      await this.audit.log(
        { entity: 'Payable', entityId: input.month, action: 'GENERATE', userId, ip, changes: { month: input.month, created: missing.length, automatic } },
        tx,
      );
      return missing.length;
    });
  }
}
