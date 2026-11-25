import { ConflictException, Injectable, UnprocessableEntityException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import { type BulkFilter, type BulkPricingApplyInput, type BulkPricingInput, type BulkStockMinInput, type PriceBreakdown } from '@maxi/shared';
import { ActorService } from '../auth/actor.service';
import { AuditService } from '../audit/audit.service';
import { guarded } from '../common/prisma-errors';
import { LABEL_SELECT, productLabel, type ProductLabel } from '../pricing/product-label';
import { PricingService } from '../pricing/pricing.service';
import { PrismaService } from '../prisma/prisma.service';
import { buildProductWhere, priceColumns, priceOrFail, productRefs } from './product-helpers';

type Tx = Prisma.TransactionClient;

const BULK_SELECT = {
  ...LABEL_SELECT,
  id: true,
  supplierId: true,
  categoryId: true,
  costGross: true,
  salePrice: true,
  marginPct: true,
} satisfies Prisma.ProductSelect;

const HISTORY_CHUNK = 500;
const TX_OPTIONS = { timeout: 60_000, maxWait: 10_000 } as const;

interface PlannedProduct {
  id: string;
  label: ProductLabel;
  beforePrice: number;
  /** The product's own margin after the change (null = follows its category / the general margin). */
  ownMarginPct: number | null;
  price: PriceBreakdown;
}

interface BulkPlan {
  planned: PlannedProduct[];
  skipped: Array<ProductLabel & { reason: string }>;
  hash: string;
}

/** Mass edits over a filter. Margin edits follow the same preview -> confirm (hash) flow as the settings. */
@Injectable()
export class BulkService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly actor: ActorService,
    private readonly pricing: PricingService,
  ) {}

  // ---------- stock_min ----------

  /** How many products would change, and how many of them would also get their target raised (target >= minimum, always). */
  async previewStockMin(input: BulkStockMinInput) {
    const where = this.where(input.filter);
    const [matched, targetRaised] = await Promise.all([
      this.prisma.product.count({ where }),
      this.prisma.product.count({ where: { AND: [where, { targetStock: { lt: input.stockMin } }] } }),
    ]);
    return { matchedCount: matched, targetRaisedCount: targetRaised, stockMin: input.stockMin };
  }

  async applyStockMin(input: BulkStockMinInput, ip?: string) {
    const userId = await this.actor.getId();
    return guarded(() =>
      this.prisma.$transaction(async (tx) => {
        // The ids are fixed first: filters such as "stock bajo" depend on the very minimum being changed.
        const ids = (await tx.product.findMany({ where: this.where(input.filter), select: { id: true } })).map((p) => p.id);
        let targetRaised = 0;
        for (let i = 0; i < ids.length; i += HISTORY_CHUNK) {
          const chunk = ids.slice(i, i + HISTORY_CHUNK);
          const raised = await tx.product.updateMany({
            where: { id: { in: chunk }, targetStock: { lt: input.stockMin } },
            data: { targetStock: input.stockMin },
          });
          targetRaised += raised.count;
          await tx.product.updateMany({ where: { id: { in: chunk } }, data: { stockMin: input.stockMin } });
        }
        await this.audit.log(
          {
            entity: 'Product',
            entityId: 'BULK',
            action: 'BULK_STOCK_MIN',
            userId,
            ip,
            changes: { filter: input.filter, stockMin: input.stockMin, updated: ids.length, targetRaised },
          },
          tx,
        );
        return { updatedCount: ids.length, targetRaisedCount: targetRaised };
      }, TX_OPTIONS),
    );
  }

  // ---------- pricing ----------

  async previewPricing(input: BulkPricingInput) {
    const plan = await this.plan(this.prisma, input.filter, input.marginPct);
    const priceChanged = plan.planned.filter((p) => p.price.salePrice !== p.beforePrice);
    return {
      matchedCount: plan.planned.length + plan.skipped.length,
      pricedCount: plan.planned.length,
      priceChangedCount: priceChanged.length,
      skippedCount: plan.skipped.length,
      skipped: plan.skipped.slice(0, 20),
      sample: priceChanged.slice(0, 50).map((p) => ({ ...p.label, beforePrice: p.beforePrice, afterPrice: p.price.salePrice })),
      hash: plan.hash,
    };
  }

  async applyPricing(input: BulkPricingApplyInput, ip?: string) {
    const userId = await this.actor.getId();
    return guarded(() =>
      this.prisma.$transaction(async (tx) => {
        const plan = await this.plan(tx, input.filter, input.marginPct);
        if (plan.hash !== input.expectedHash) {
          throw new ConflictException('Los datos cambiaron desde la vista previa. Genera la vista previa de nuevo.');
        }
        if (plan.skipped.length > 0) {
          throw new UnprocessableEntityException(
            `${plan.skipped.length} producto(s) no se pueden recalcular (ej. ${plan.skipped[0]?.sku}: ${plan.skipped[0]?.reason}). Corrígelos o acota el filtro.`,
          );
        }

        const batchId = randomUUID();
        for (const p of plan.planned) {
          await tx.product.update({ where: { id: p.id }, data: { marginPct: p.ownMarginPct, ...priceColumns(p.price) } });
        }

        const history = plan.planned
          .filter((p) => p.price.salePrice !== p.beforePrice)
          .map((p) => ({
            productId: p.id,
            batchId,
            source: 'BULK_EDIT',
            oldValues: JSON.stringify({ salePrice: p.beforePrice }),
            newValues: JSON.stringify({ salePrice: p.price.salePrice, costNet: p.price.costNet }),
            userId,
          }));
        for (let i = 0; i < history.length; i += HISTORY_CHUNK) {
          await tx.priceHistory.createMany({ data: history.slice(i, i + HISTORY_CHUNK) });
        }

        await this.audit.log(
          {
            entity: 'Product',
            entityId: batchId,
            action: 'BULK_PRICING',
            userId,
            ip,
            changes: { filter: input.filter, marginPct: input.marginPct, productsUpdated: plan.planned.length, pricesChanged: history.length },
          },
          tx,
        );
        return { batchId, updatedCount: plan.planned.length, priceChangedCount: history.length };
      }, TX_OPTIONS),
    );
  }

  // ---------- internals ----------

  private where(filter: BulkFilter): Prisma.ProductWhereInput {
    return buildProductWhere(filter, productRefs(this.prisma));
  }

  /** What the change would do to every matching product (nothing is saved). */
  private async plan(db: Tx, filter: BulkFilter, marginPct: number | null): Promise<BulkPlan> {
    const rows = await db.product.findMany({ where: this.where(filter), select: BULK_SELECT, orderBy: { sku: 'asc' } });
    const rules = await this.pricing.loadRuleSet(db);

    const planned: PlannedProduct[] = [];
    const skipped: BulkPlan['skipped'] = [];
    for (const row of rows) {
      try {
        const price = priceOrFail(
          { id: row.id, supplierId: row.supplierId, categoryId: row.categoryId, costGross: row.costGross, ownMarginPct: marginPct },
          rules,
        );
        planned.push({ id: row.id, label: productLabel(row), beforePrice: row.salePrice, ownMarginPct: marginPct, price });
      } catch (error) {
        if (!(error instanceof UnprocessableEntityException)) throw error;
        skipped.push({ ...productLabel(row), reason: this.messageOf(error) });
      }
    }
    return { planned, skipped, hash: this.hashPlan(filter, marginPct, planned) };
  }

  private messageOf(error: UnprocessableEntityException): string {
    const response = error.getResponse();
    return typeof response === 'string' ? response : ((response as { message?: string }).message ?? 'No se puede calcular el precio');
  }

  /** Fingerprint of "this exact change producing these exact results". */
  private hashPlan(filter: BulkFilter, marginPct: number | null, planned: PlannedProduct[]): string {
    const rows = planned.map((p) => `${p.id}:${p.price.salePrice}`);
    return createHash('sha256').update(JSON.stringify({ filter, marginPct, rows })).digest('hex');
  }
}
