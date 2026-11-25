import { Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { normalizeKey, type AccountCreateInput, type AccountUpdateInput, type MechanicCreateInput, type MechanicUpdateInput } from '@maxi/shared';
import { AuditService } from '../audit/audit.service';
import { ActorService } from '../auth/actor.service';
import { guarded } from '../common/prisma-errors';
import { PrismaService } from '../prisma/prisma.service';

const DUPLICATE_MECHANIC = 'Ya existe un mecánico con ese nombre';
const DUPLICATE_ACCOUNT = 'Ya existe una cuenta con ese nombre';

/** Settings the administrator maintains for sales: who gets the mechanic's half, and the accounts money goes to. */
@Injectable()
export class SalesConfigService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly actor: ActorService,
  ) {}

  // ---------- Mechanics ----------

  async listMechanics() {
    const rows = await this.prisma.mechanic.findMany({
      orderBy: [{ isActive: 'desc' }, { isDefault: 'desc' }, { name: 'asc' }],
      select: { id: true, name: true, isActive: true, isDefault: true, _count: { select: { sales: true } } },
    });
    return rows.map(({ _count, ...rest }) => ({ ...rest, salesCount: _count.sales }));
  }

  async createMechanic(input: MechanicCreateInput, ip?: string) {
    const userId = await this.actor.getId();
    return guarded(
      () =>
        this.prisma.$transaction(async (tx) => {
          // The first mechanic becomes the default so sales need no extra click.
          const isDefault = input.isDefault === true || (await tx.mechanic.count({ where: { isActive: true, isDefault: true } })) === 0;
          if (isDefault) await tx.mechanic.updateMany({ where: { isDefault: true }, data: { isDefault: false } });
          const created = await tx.mechanic.create({
            data: { name: input.name, nameKey: normalizeKey(input.name), isDefault },
            select: { id: true, name: true, isActive: true, isDefault: true },
          });
          await this.audit.log({ entity: 'Mechanic', entityId: created.id, action: 'CREATE', userId, ip, changes: { name: created.name, isDefault } }, tx);
          return created;
        }),
      DUPLICATE_MECHANIC,
    );
  }

  async updateMechanic(id: string, input: MechanicUpdateInput, ip?: string) {
    const userId = await this.actor.getId();
    return guarded(
      () =>
        this.prisma.$transaction(async (tx) => {
          const current = await tx.mechanic.findUnique({ where: { id }, select: { isActive: true, isDefault: true } });
          if (!current) throw new NotFoundException('Mecánico no encontrado');
          const isActive = input.isActive ?? current.isActive;
          if (input.isDefault === true && !isActive) throw new UnprocessableEntityException('Un mecánico desactivado no puede ser el predeterminado');
          // A deactivated mechanic stops being the default; the first active one takes over when it is needed.
          const isDefault = isActive && (input.isDefault ?? current.isDefault);
          if (isDefault) await tx.mechanic.updateMany({ where: { isDefault: true, NOT: { id } }, data: { isDefault: false } });

          const updated = await tx.mechanic.update({
            where: { id },
            data: { ...(input.name && { name: input.name, nameKey: normalizeKey(input.name) }), isActive, isDefault },
            select: { id: true, name: true, isActive: true, isDefault: true },
          });
          if (!isDefault && !(await tx.mechanic.findFirst({ where: { isDefault: true, isActive: true }, select: { id: true } }))) {
            const next = await tx.mechanic.findFirst({ where: { isActive: true }, orderBy: { name: 'asc' }, select: { id: true } });
            if (next) await tx.mechanic.update({ where: { id: next.id }, data: { isDefault: true } });
          }
          await this.audit.log({ entity: 'Mechanic', entityId: id, action: 'UPDATE', userId, ip, changes: { ...input } }, tx);
          return updated;
        }),
      DUPLICATE_MECHANIC,
    );
  }

  // ---------- Payment accounts ----------

  async listAccounts() {
    const rows = await this.prisma.paymentAccount.findMany({
      orderBy: [{ isActive: 'desc' }, { sortOrder: 'asc' }],
      select: { id: true, name: true, kind: true, isActive: true, _count: { select: { payments: true } } },
    });
    return rows.map(({ _count, ...rest }) => ({ ...rest, paymentsCount: _count.payments }));
  }

  async createAccount(input: AccountCreateInput, ip?: string) {
    const userId = await this.actor.getId();
    return guarded(
      () =>
        this.prisma.$transaction(async (tx) => {
          const last = await tx.paymentAccount.aggregate({ _max: { sortOrder: true } });
          const created = await tx.paymentAccount.create({
            data: { name: input.name, nameKey: normalizeKey(input.name), kind: input.kind, sortOrder: (last._max.sortOrder ?? 0) + 1 },
            select: { id: true, name: true, kind: true, isActive: true },
          });
          await this.audit.log(
            { entity: 'PaymentAccount', entityId: created.id, action: 'CREATE', userId, ip, changes: { name: created.name, kind: created.kind } },
            tx,
          );
          return created;
        }),
      DUPLICATE_ACCOUNT,
    );
  }

  async updateAccount(id: string, input: AccountUpdateInput, ip?: string) {
    const userId = await this.actor.getId();
    return guarded(
      () =>
        this.prisma.$transaction(async (tx) => {
          const current = await tx.paymentAccount.findUnique({ where: { id }, select: { kind: true } });
          if (!current) throw new NotFoundException('Cuenta no encontrada');
          // Expenses and the mechanic's pay always come out of cash, so it must stay available.
          if (input.isActive === false && current.kind === 'CASH') throw new UnprocessableEntityException('La cuenta de efectivo no se puede desactivar');
          const updated = await tx.paymentAccount.update({
            where: { id },
            data: {
              ...(input.name && { name: input.name, nameKey: normalizeKey(input.name) }),
              ...(input.isActive !== undefined && { isActive: input.isActive }),
            },
            select: { id: true, name: true, kind: true, isActive: true },
          });
          await this.audit.log({ entity: 'PaymentAccount', entityId: id, action: 'UPDATE', userId, ip, changes: { ...input } }, tx);
          return updated;
        }),
      DUPLICATE_ACCOUNT,
    );
  }
}
