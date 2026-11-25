import { Injectable, Logger, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { appendFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ActorService } from '../auth/actor.service';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  backupDir,
  backupPath,
  inspectBackup,
  listBackups,
  newBackupName,
  pendingRestoreFile,
  readRestoreHistory,
  restoreHistoryFile,
} from './backup-files';

/** Exit code that asks scripts/serve.mjs to apply the pending restore and start the app again. */
export const RESTART_EXIT_CODE = 75;

/**
 * Copies of the whole database made from the app, downloads and restores (administrator only). A restore never touches the open
 * database: it saves a safety copy of the current data, leaves the restore pending and restarts the app; the launcher swaps the file
 * BEFORE the database is opened again and applies any missing migration.
 */
@Injectable()
export class BackupsService {
  private readonly logger = new Logger(BackupsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly actor: ActorService,
  ) {}

  list() {
    return {
      folder: backupDir(),
      // The in-app restore needs the launcher that brings the app back (start.bat / npm run start).
      canRestore: process.env.MAXI_SUPERVISED === '1',
      backups: listBackups(),
      restores: readRestoreHistory(),
    };
  }

  /** A consistent copy of the database right now (SQLite VACUUM INTO, safe while the app is in use). */
  async create(ip?: string) {
    const userId = await this.actor.getId();
    const name = await this.snapshot('-manual');
    // A copy that cannot be opened is worse than none (it gives false peace of mind): check it right away.
    const problem = inspectBackup(join(backupDir(), name));
    if (problem) {
      rmSync(join(backupDir(), name), { force: true });
      throw new UnprocessableEntityException(`La copia no quedó bien (${problem}). Intenta de nuevo.`);
    }
    await this.audit.log({ entity: 'Backup', entityId: name, action: 'CREATE', userId, ip, changes: { name } });
    return listBackups().find((b) => b.name === name);
  }

  /** Deletes a copy to free disk space. The most recent copy is never deleted (there must always be one to go back to). */
  async remove(name: string, ip?: string) {
    const path = this.pathOf(name);
    if (listBackups()[0]?.name === name) throw new UnprocessableEntityException('La copia más reciente no se elimina: siempre debe quedar una para volver atrás.');
    rmSync(path);
    await this.audit.log({ entity: 'Backup', entityId: name, action: 'DELETE', userId: await this.actor.getId(), ip, changes: { name } });
    return this.list();
  }

  pathOf(name: string): string {
    const path = backupPath(name);
    if (!path) throw new NotFoundException('Copia no encontrada');
    return path;
  }

  async logDownload(name: string, ip?: string): Promise<void> {
    await this.audit.log({ entity: 'Backup', entityId: name, action: 'DOWNLOAD', userId: await this.actor.getId(), ip, changes: { name } });
  }

  /**
   * Schedules the restore of a copy and restarts the app. Before that: the copy is checked, the action is audited and a safety copy
   * of the current data is made (so the restore itself can be undone by restoring that one).
   */
  async restore(name: string, ip?: string) {
    if (process.env.MAXI_SUPERVISED !== '1') {
      throw new UnprocessableEntityException('Para restaurar desde la app, inicia el sistema con scripts\\start.bat (así vuelve a arrancar solo).');
    }
    const source = this.pathOf(name);
    const problem = inspectBackup(source);
    if (problem) throw new UnprocessableEntityException(problem);

    const user = await this.actor.getId();
    await this.audit.log({ entity: 'Backup', entityId: name, action: 'RESTORE', userId: user, ip, changes: { name } });
    const safety = await this.snapshot('-antes-de-restaurar');
    writeFileSync(pendingRestoreFile(), JSON.stringify({ source, safety, requestedAt: new Date().toISOString(), userId: user }));
    appendFileSync(restoreHistoryFile(), `${new Date().toISOString()} · se restauró ${name} (copia previa: ${safety})\n`);
    this.logger.warn(`Restauración programada desde ${name}. La app se reinicia.`);
    this.restartSoon();
    return { restarting: true, safety };
  }

  private async snapshot(suffix: '-manual' | '-antes-de-restaurar'): Promise<string> {
    const name = newBackupName(suffix);
    // A bound parameter (never text concatenated into SQL).
    await this.prisma.$executeRaw`VACUUM INTO ${join(backupDir(), name)}`;
    return name;
  }

  /** Leaves time to answer the request, then exits with the code that makes the launcher restore and start again. */
  protected restartSoon(): void {
    setTimeout(() => process.exit(RESTART_EXIT_CODE), 800);
  }
}
