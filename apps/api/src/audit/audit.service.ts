import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export interface AuditEntry {
  entity: string;
  entityId: string;
  action: string;
  userId?: string | null;
  ip?: string | null;
  changes?: Record<string, unknown> | null;
}

type AuditDb = Pick<Prisma.TransactionClient, 'auditLog'>;

/** Writes one append-only audit record. Also used outside Nest (the emergency command line tools). */
export async function writeAuditLog(db: AuditDb, entry: AuditEntry): Promise<void> {
  await db.auditLog.create({
    data: {
      entity: entry.entity,
      entityId: entry.entityId,
      action: entry.action,
      userId: entry.userId ?? null,
      ip: entry.ip ?? null,
      changes: entry.changes ? JSON.stringify(entry.changes) : null,
    },
  });
}

/** Writes append-only audit records. Never put passwords, tokens or secrets in `changes`. */
@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Pass `db` (the transaction client) when logging inside a transaction, so the audit record
   * commits or rolls back together with the change it describes.
   */
  async log(entry: AuditEntry, db: AuditDb = this.prisma): Promise<void> {
    await writeAuditLog(db, entry);
  }
}
