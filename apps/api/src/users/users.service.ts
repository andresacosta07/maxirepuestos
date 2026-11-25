import { Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import type { PinResetInput, Role, UserCreateInput, UserUpdateInput } from '@maxi/shared';
import { ActorService } from '../auth/actor.service';
import { hashPin } from '../auth/pin-hasher';
import { AuditService } from '../audit/audit.service';
import { guarded } from '../common/prisma-errors';
import { PrismaService } from '../prisma/prisma.service';

const LAST_ADMIN = 'Debe quedar al menos un administrador activo';

/** Explicit whitelist: the PIN hash never leaves the server. */
const USER_SELECT = {
  id: true,
  name: true,
  username: true,
  role: true,
  isActive: true,
  lockedUntil: true,
  createdAt: true,
} as const;

type UserRow = {
  id: string;
  name: string;
  username: string | null;
  role: string;
  isActive: boolean;
  lockedUntil: Date | null;
  createdAt: Date;
};

const serialize = (row: UserRow, lastLoginAt: Date | null) => ({
  id: row.id,
  name: row.name,
  username: row.username ?? '',
  role: row.role as Role,
  isActive: row.isActive,
  isLocked: row.lockedUntil !== null && row.lockedUntil > new Date(),
  createdAt: row.createdAt.toISOString(),
  lastLoginAt: lastLoginAt?.toISOString() ?? null,
});

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly actor: ActorService,
  ) {}

  /** The people who can sign in (the old "Usuario local" that signed past changes is not listed). */
  async list() {
    const rows = await this.prisma.user.findMany({ where: { username: { not: null } }, orderBy: { name: 'asc' }, select: USER_SELECT });
    const lastLogins = await this.lastLogins(rows.map((row) => row.id));
    return rows.map((row) => serialize(row, lastLogins.get(row.id) ?? null));
  }

  /**
   * When each person last signed in. It comes from the audit log, which is never deleted
   * (sessions are deleted when someone signs out, so they cannot tell it).
   */
  private async lastLogins(ids: string[]): Promise<Map<string, Date>> {
    const rows = await this.prisma.auditLog.groupBy({
      by: ['userId'],
      where: { entity: 'User', action: { in: ['LOGIN', 'SETUP'] }, userId: { in: ids } },
      _max: { createdAt: true },
    });
    return new Map(rows.flatMap((row) => (row.userId && row._max.createdAt ? [[row.userId, row._max.createdAt] as const] : [])));
  }

  async create(input: UserCreateInput, ip?: string) {
    const actorId = await this.actor.getId();
    const passwordHash = await hashPin(input.pin);
    const created = await guarded(
      () =>
        this.prisma.$transaction(async (tx) => {
          const user = await tx.user.create({ data: { name: input.name, username: input.username, role: input.role, passwordHash }, select: USER_SELECT });
          // Never log the PIN.
          await this.audit.log(
            {
              entity: 'User',
              entityId: user.id,
              action: 'CREATE',
              userId: actorId,
              ip,
              changes: { username: input.username, name: input.name, role: input.role },
            },
            tx,
          );
          return user;
        }),
      'Ese usuario ya existe',
    );
    return serialize(created, null); // a new person has not signed in yet
  }

  async update(id: string, input: UserUpdateInput, ip?: string) {
    const actorId = await this.actor.getId();
    const updated = await this.prisma.$transaction(async (tx) => {
      const current = await tx.user.findFirst({ where: { id, username: { not: null } } });
      if (!current) throw new NotFoundException('Usuario no encontrado');

      const losesAdmin = current.role === 'ADMIN' && current.isActive && (input.role === 'VENDEDOR' || input.isActive === false);
      if (losesAdmin && (await tx.user.count({ where: { role: 'ADMIN', isActive: true, username: { not: null } } })) <= 1) {
        throw new UnprocessableEntityException(LAST_ADMIN);
      }

      const user = await tx.user.update({ where: { id }, data: input, select: USER_SELECT });
      // A deactivated person, or one whose role changed, must sign in again.
      if (input.isActive === false || (input.role !== undefined && input.role !== current.role)) await tx.session.deleteMany({ where: { userId: id } });
      await this.audit.log({ entity: 'User', entityId: id, action: 'UPDATE', userId: actorId, ip, changes: { changes: input } }, tx);
      return user;
    });
    return serialize(updated, (await this.lastLogins([id])).get(id) ?? null);
  }

  /** An administrator sets a new PIN for someone: it also unlocks the account and closes every session. */
  async resetPin(id: string, input: PinResetInput, ip?: string) {
    const actorId = await this.actor.getId();
    const passwordHash = await hashPin(input.pin);
    await this.prisma.$transaction(async (tx) => {
      const found = await tx.user.findFirst({ where: { id, username: { not: null } }, select: { id: true } });
      if (!found) throw new NotFoundException('Usuario no encontrado');
      await tx.user.update({ where: { id }, data: { passwordHash, failedLogins: 0, lockedUntil: null, lockLevel: 0 } });
      await tx.session.deleteMany({ where: { userId: id } });
      await this.audit.log({ entity: 'User', entityId: id, action: 'RESET_PIN', userId: actorId, ip }, tx);
    });
    return { ok: true };
  }
}
