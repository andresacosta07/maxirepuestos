import { randomInt } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { newPinSchema } from '@maxi/shared';
import { writeAuditLog } from '../audit/audit.service';
import { hashPin } from './pin-hasher';

/** The temporary PIN has the maximum length: the person changes it right away with «Cambiar mi PIN». */
const EMERGENCY_PIN_LENGTH = 6;

/** A random PIN that the app itself would accept (never a trivial one such as 111111 or 123456). */
export function randomPin(): string {
  for (;;) {
    const pin = Array.from({ length: EMERGENCY_PIN_LENGTH }, () => randomInt(10)).join('');
    if (newPinSchema.safeParse(pin).success) return pin;
  }
}

export interface AdminAccount {
  username: string;
  name: string;
}

/** The administrators who can sign in (the ones an emergency reset can help). */
export async function activeAdmins(prisma: PrismaClient): Promise<AdminAccount[]> {
  const rows = await prisma.user.findMany({
    where: { role: 'ADMIN', isActive: true, username: { not: null } },
    orderBy: { name: 'asc' },
    select: { username: true, name: true },
  });
  return rows.map((row) => ({ username: row.username ?? '', name: row.name }));
}

export class EmergencyResetError extends Error {}

/**
 * Last resort when no administrator can sign in (forgotten PINs, or the AUTH_SECRET changed when moving to another PC):
 * gives an ACTIVE administrator a new random PIN hashed with the CURRENT secret, unlocks the account, closes its sessions
 * and leaves it in the audit log (never the PIN). It only runs on the server PC, from the command line.
 */
export async function emergencyResetPin(prisma: PrismaClient, username: string): Promise<AdminAccount & { pin: string }> {
  const user = await prisma.user.findUnique({ where: { username: username.trim().toLowerCase() } });
  if (!user || user.role !== 'ADMIN') throw new EmergencyResetError(`«${username}» no es un administrador.`);
  if (!user.isActive) throw new EmergencyResetError(`El administrador «${username}» está desactivado.`);

  const pin = randomPin();
  const passwordHash = await hashPin(pin);
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: user.id }, data: { passwordHash, failedLogins: 0, lockedUntil: null, lockLevel: 0 } });
    await tx.session.deleteMany({ where: { userId: user.id } });
    // Nobody is signed in: the record is signed by the account itself and says it came from the emergency tool.
    await writeAuditLog(tx, { entity: 'User', entityId: user.id, action: 'RESET_PIN', userId: user.id, changes: { emergency: true, via: 'admin:reset-pin' } });
  });
  return { username: user.username ?? username, name: user.name, pin };
}
