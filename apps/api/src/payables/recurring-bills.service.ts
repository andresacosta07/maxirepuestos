import { Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  buildSearchText,
  dueDateOf,
  normalizeKey,
  type GenerateRecurringInput,
  type RecurringBillRow,
  type RecurringCreateInput,
  type RecurringKind,
  type RecurringUpdateInput,
} from '@maxi/shared';
import { AuditService } from '../audit/audit.service';
import { ActorService } from '../auth/actor.service';
import { today } from '../cash/cash-rules';
import { guarded } from '../common/prisma-errors';
import { PrismaService } from '../prisma/prisma.service';

/**
 * FACTURAS FIJAS DEL MES (arriendo, servicios…): las plantillas, «generar las del mes», deshacer un mes generado por error y la
 * creación AUTOMÁTICA del mes actual. B-22 de AUDITORIA.md: antes vivían dentro de PayablesService.
 */
@Injectable()
export class RecurringBillsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly actor: ActorService,
  ) {}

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
  async ensureCurrentMonth(): Promise<void> {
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
