import { randomInt } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import { newPinSchema } from '@maxi/shared';
import { writeAuditLog } from '../audit/audit.service';
import { hashPin } from './pin-hasher';

/** El PIN temporal tiene el largo máximo: la persona lo cambia enseguida con «Cambiar mi PIN». */
const EMERGENCY_PIN_LENGTH = 6;

/** Un PIN aleatorio que la app misma aceptaría (nunca uno trivial como 111111 o 123456). */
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

/** Los administradores que pueden entrar (a quienes puede ayudar el restablecimiento de emergencia). */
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
 * Último recurso cuando ningún administrador puede entrar (PIN olvidados, o cambió el AUTH_SECRET al mudar de PC): da a un
 * administrador ACTIVO un PIN aleatorio nuevo cifrado con el secreto ACTUAL, desbloquea la cuenta, cierra sus sesiones y lo
 * deja en la auditoría (nunca el PIN). Solo corre en el PC servidor, desde la línea de comandos.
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
    // Nadie ha iniciado sesión: el registro lo firma la misma cuenta y dice que vino de la herramienta de emergencia.
    await writeAuditLog(tx, { entity: 'User', entityId: user.id, action: 'RESET_PIN', userId: user.id, changes: { emergency: true, via: 'admin:reset-pin' } });
  });
  return { username: user.username ?? username, name: user.name, pin };
}
