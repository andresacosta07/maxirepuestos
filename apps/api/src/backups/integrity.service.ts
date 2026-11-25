import { Injectable } from '@nestjs/common';
import { dirname, parse } from 'node:path';
import { PrismaService } from '../prisma/prisma.service';
import { backupDir, databasePath, listBackups } from './backup-files';

export interface IntegrityCheck {
  id: string;
  label: string;
  /** ok = fine; warn = works, but act on it; error = data that does not add up (or the file is damaged). */
  status: 'ok' | 'warn' | 'error';
  detail: string;
}

/** Tables that must keep their database rules (append-only, non-negative stock, valid money). */
const GUARDED_TABLES = ['Product', 'StockMovement', 'AuditLog', 'PriceHistory', 'Sale', 'SaleLine', 'SalePayment', 'CashEntry', 'Payable'];
const DAY_MS = 86_400_000;

type CountRow = { n: bigint | number };
const countOf = (rows: CountRow[]): number => Number(rows[0]?.n ?? 0);

/**
 * "Revisar la información": checks, without changing anything, that the database file is healthy and that the business numbers add
 * up (stock = its kardex, sales = their lines and payments, bills = their payments), that the protection rules are in place and that
 * there are recent backups. Only fixed SQL with no user input (read-only).
 */
@Injectable()
export class IntegrityService {
  constructor(private readonly prisma: PrismaService) {}

  async run(): Promise<{ ranAt: string; checks: IntegrityCheck[] }> {
    const checks = [
      await this.fileHealth(),
      await this.foreignKeys(),
      await this.stockVsKardex(),
      await this.negativeStock(),
      await this.salesAddUp(),
      await this.billsAddUp(),
      await this.protections(),
      await this.durability(),
      this.backupsRecent(),
      this.backupsElsewhere(),
    ];
    return { ranAt: new Date().toISOString(), checks };
  }

  private async fileHealth(): Promise<IntegrityCheck> {
    const rows = await this.prisma.$queryRaw<Array<{ integrity_check: string }>>`PRAGMA integrity_check`;
    const ok = rows.length === 1 && rows[0]?.integrity_check === 'ok';
    return {
      id: 'file',
      label: 'El archivo de la base de datos está sano',
      status: ok ? 'ok' : 'error',
      detail: ok ? 'SQLite revisó todo el archivo: sin daños.' : 'SQLite encontró daños: restaura la copia más reciente y avisa al soporte.',
    };
  }

  private async foreignKeys(): Promise<IntegrityCheck> {
    const rows = await this.prisma.$queryRaw<unknown[]>`PRAGMA foreign_key_check`;
    return {
      id: 'links',
      label: 'Todo lo relacionado existe (ventas, productos, usuarios…)',
      status: rows.length === 0 ? 'ok' : 'error',
      detail: rows.length === 0 ? 'Ningún registro apunta a algo que no existe.' : `${rows.length} registros apuntan a datos que no existen.`,
    };
  }

  private async stockVsKardex(): Promise<IntegrityCheck> {
    const n = countOf(
      await this.prisma.$queryRaw<CountRow[]>`
        SELECT COUNT(*) AS n FROM "Product" p
        WHERE p."stockOnHand" <> COALESCE((SELECT SUM(m."signedDelta") FROM "StockMovement" m WHERE m."productId" = p."id"), 0)`,
    );
    return {
      id: 'stock',
      label: 'El stock de cada producto coincide con su kardex',
      status: n === 0 ? 'ok' : 'error',
      detail: n === 0 ? 'Cada unidad en stock tiene sus movimientos de entrada y salida.' : `${n} productos tienen un stock que no cuadra con sus movimientos.`,
    };
  }

  private async negativeStock(): Promise<IntegrityCheck> {
    const n = countOf(await this.prisma.$queryRaw<CountRow[]>`SELECT COUNT(*) AS n FROM "Product" WHERE "stockOnHand" < 0`);
    return {
      id: 'negative',
      label: 'Ningún producto tiene stock negativo',
      status: n === 0 ? 'ok' : 'error',
      detail: n === 0 ? 'Sin stock negativo.' : `${n} productos con stock negativo.`,
    };
  }

  private async salesAddUp(): Promise<IntegrityCheck> {
    const n = countOf(
      await this.prisma.$queryRaw<CountRow[]>`
        SELECT COUNT(*) AS n FROM "Sale" s
        WHERE s."total" <> COALESCE((SELECT SUM(l."lineTotal") FROM "SaleLine" l WHERE l."saleId" = s."id"), 0)
           OR s."paidTotal" <> COALESCE((SELECT SUM(p."amount") FROM "SalePayment" p WHERE p."saleId" = s."id"), 0)
           OR (s."status" = 'PAID' AND s."paidTotal" <> s."total")
           OR (s."status" = 'OPEN' AND s."paidTotal" >= s."total")`,
    );
    return {
      id: 'sales',
      label: 'Cada venta suma bien (líneas, pagos y estado)',
      status: n === 0 ? 'ok' : 'error',
      detail: n === 0 ? 'El total de cada venta es la suma de sus líneas y lo pagado la suma de sus pagos.' : `${n} ventas no suman bien.`,
    };
  }

  private async billsAddUp(): Promise<IntegrityCheck> {
    const n = countOf(
      await this.prisma.$queryRaw<CountRow[]>`
        SELECT COUNT(*) AS n FROM "Payable" b
        WHERE b."paidTotal" <> COALESCE((SELECT -SUM(e."amount") FROM "CashEntry" e
                                         WHERE e."payableId" = b."id" AND e."type" = 'BILL_PAYMENT' AND e."voidedAt" IS NULL), 0)`,
    );
    return {
      id: 'bills',
      label: 'Lo pagado de cada factura coincide con sus pagos',
      status: n === 0 ? 'ok' : 'error',
      detail: n === 0 ? 'Cada factura tiene registrados los pagos que suma.' : `${n} facturas no cuadran con sus pagos.`,
    };
  }

  private async protections(): Promise<IntegrityCheck> {
    const rows = await this.prisma.$queryRaw<Array<{ tbl_name: string }>>`SELECT DISTINCT tbl_name FROM sqlite_master WHERE type = 'trigger'`;
    const present = new Set(rows.map((r) => r.tbl_name));
    const missing = GUARDED_TABLES.filter((t) => !present.has(t));
    return {
      id: 'rules',
      label: 'Las reglas que protegen los datos están activas',
      status: missing.length === 0 ? 'ok' : 'error',
      detail:
        missing.length === 0
          ? 'El historial, el kardex y la auditoría no se pueden borrar ni editar; el stock no puede quedar negativo.'
          : `Faltan reglas en: ${missing.join(', ')}.`,
    };
  }

  private async durability(): Promise<IntegrityCheck> {
    const journal = await this.prisma.$queryRaw<Array<{ journal_mode: string }>>`PRAGMA journal_mode`;
    const sync = await this.prisma.$queryRaw<Array<{ synchronous: bigint | number }>>`PRAGMA synchronous`;
    const mode = journal[0]?.journal_mode ?? '?';
    const level = Number(sync[0]?.synchronous ?? 0); // 2 = FULL, 1 = NORMAL
    const ok = mode.toLowerCase() === 'wal' && level >= 1;
    return {
      id: 'durability',
      label: 'Cada cambio se guarda en el disco al confirmarse',
      status: ok ? 'ok' : 'warn',
      detail: ok
        ? `Modo ${mode.toUpperCase()} con escritura ${level >= 2 ? 'completa' : 'normal'}: un corte de luz no daña el archivo.`
        : `Modo ${mode} (synchronous ${level}).`,
    };
  }

  private backupsRecent(): IntegrityCheck {
    const all = listBackups();
    const latest = all[0];
    const latestAuto = all.find((b) => b.kind === 'AUTO');
    if (!latest) return { id: 'backups', label: 'Hay copias de seguridad recientes', status: 'error', detail: 'No hay ninguna copia. Crea una ahora.' };
    const days = (iso: string) => Math.floor((Date.now() - new Date(iso).getTime()) / DAY_MS);
    const autoOk = latestAuto !== undefined && days(latestAuto.createdAt) <= 2;
    return {
      id: 'backups',
      label: 'Hay copias de seguridad recientes',
      status: autoOk ? 'ok' : 'warn',
      detail: autoOk
        ? `La última copia automática es de hace ${days(latestAuto.createdAt)} día(s).`
        : `La copia automática diaria no está corriendo${latestAuto ? ` (la última es de hace ${days(latestAuto.createdAt)} días)` : ''}. Actívala con scripts\\schedule-backup.ps1. Mientras tanto, crea copias manuales.`,
    };
  }

  private backupsElsewhere(): IntegrityCheck {
    const sameDisk = parse(backupDir()).root.toLowerCase() === parse(dirname(databasePath())).root.toLowerCase();
    return {
      id: 'offsite',
      label: 'Las copias quedan fuera del disco de la base',
      status: sameDisk ? 'warn' : 'ok',
      detail: sameDisk
        ? 'Las copias están en el mismo disco que la base: si el disco se daña se pierden ambas. Descarga copias a una USB o la nube con frecuencia (o define BACKUP_DIR en otro disco).'
        : 'Las copias están en otro disco.',
    };
  }
}
