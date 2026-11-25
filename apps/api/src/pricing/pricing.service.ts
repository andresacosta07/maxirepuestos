import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import {
  PricingError,
  ROUNDING_RULES,
  applyChangeToRuleSet,
  planRuleChange,
  priceProduct,
  scopeOfChange,
  type ApplyRuleChangeInput,
  type ChangeScope,
  type GeneralPricing,
  type PlanProduct,
  type RoundingRule,
  type RuleChange,
  type RuleChangePlan,
  type RuleSet,
} from '@maxi/shared';
import { AuditService } from '../audit/audit.service';
import { ActorService } from '../auth/actor.service';
import { PrismaService } from '../prisma/prisma.service';
import { LABEL_SELECT, productLabel, type ProductLabel } from './product-label';

type Db = Prisma.TransactionClient;

const PRODUCT_SELECT = {
  ...LABEL_SELECT,
  id: true,
  supplierId: true,
  categoryId: true,
  costGross: true,
  salePrice: true,
  marginPct: true,
} satisfies Prisma.ProductSelect;

type ProductRow = Prisma.ProductGetPayload<{ select: typeof PRODUCT_SELECT }>;

interface Computation {
  after: RuleSet;
  plan: RuleChangePlan;
  labelById: Map<string, ProductLabel>;
  hash: string;
}

const HISTORY_CHUNK = 500;
const TX_OPTIONS = { timeout: 60_000, maxWait: 10_000 } as const;
const GENERAL_WHERE = { supplierId: null, categoryId: null } as const;

function toPlanProduct(row: ProductRow): PlanProduct {
  return {
    id: row.id,
    supplierId: row.supplierId,
    categoryId: row.categoryId,
    costGross: row.costGross,
    salePrice: row.salePrice,
    ownMarginPct: row.marginPct,
  };
}

@Injectable()
export class PricingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly actor: ActorService,
  ) {}

  // ---------- Reading ----------

  /** The whole configuration: general values, supplier discounts and category margins. */
  async listRules() {
    const rows = await this.prisma.pricingRule.findMany({
      include: { supplier: { select: { id: true, name: true } }, category: { select: { id: true, name: true } } },
    });

    const general = rows.find((r) => r.supplierId === null && r.categoryId === null);
    return {
      general: general ? this.toGeneral(general) : null,
      suppliers: rows
        .filter((r) => r.supplier && r.categoryId === null && r.discountPct !== null)
        .map((r) => ({ supplierId: r.supplier!.id, name: r.supplier!.name, discountPct: r.discountPct as number })),
      categories: rows
        .filter((r) => r.category && r.supplierId === null && r.marginPct !== null)
        .map((r) => ({ categoryId: r.category!.id, name: r.category!.name, marginPct: r.marginPct as number })),
    };
  }

  async history() {
    const batches = await this.prisma.priceHistory.findMany({
      where: { batchId: { not: null } },
      distinct: ['batchId'],
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: { batchId: true, source: true, ruleId: true, createdAt: true, user: { select: { name: true } } },
    });
    const ids = batches.map((b) => b.batchId).filter((id): id is string => id !== null);
    const counts = await this.prisma.priceHistory.groupBy({
      by: ['batchId'],
      where: { batchId: { in: ids } },
      _count: { _all: true },
    });
    const countById = new Map(counts.map((c) => [c.batchId, c._count._all]));

    return batches.map((b) => ({
      batchId: b.batchId,
      source: b.source,
      ruleId: b.ruleId,
      createdAt: b.createdAt,
      user: b.user.name,
      productsChanged: countById.get(b.batchId) ?? 0,
    }));
  }

  /** Shows which values apply to a product (and where its margin comes from), and the resulting price. */
  async resolveProduct(productId: string) {
    const row = await this.prisma.product.findUnique({ where: { id: productId }, select: PRODUCT_SELECT });
    if (!row) throw new NotFoundException('Producto no encontrado');

    const rules = await this.loadRuleSet(this.prisma);
    try {
      const { resolved, price } = priceProduct(toPlanProduct(row), rules);
      return { productId: row.id, sku: row.sku, resolved, price, error: null };
    } catch (error) {
      if (!(error instanceof PricingError)) throw error;
      return { productId: row.id, sku: row.sku, resolved: null, price: null, error: error.message };
    }
  }

  // ---------- Preview / apply ----------

  /** Calculates what a change would do WITHOUT saving anything. */
  async preview(change: RuleChange) {
    const c = await this.compute(this.prisma, change);
    const priceChanged = c.plan.changes.filter((item) => item.priceChanged);

    return {
      affectedCount: c.plan.changes.length,
      priceChangedCount: priceChanged.length,
      unaffectedCount: c.plan.unaffectedCount,
      skippedCount: c.plan.skipped.length,
      skipped: c.plan.skipped.slice(0, 20).map((s) => ({ ...this.labelOf(c, s.productId), reason: s.reason })),
      sample: priceChanged.slice(0, 50).map((item) => ({
        ...this.labelOf(c, item.productId),
        beforePrice: item.beforeSalePrice,
        afterPrice: item.after.salePrice,
      })),
      hash: c.hash,
    };
  }

  /** Saves a change and recalculates the affected products, atomically. */
  async apply(input: ApplyRuleChangeInput, ip: string | undefined) {
    const { expectedHash, ...change } = input;
    const userId = await this.actor.getId();
    return this.prisma.$transaction(async (tx) => {
      const c = await this.compute(tx, change);
      if (c.hash !== expectedHash) {
        throw new ConflictException('Los datos cambiaron desde la vista previa. Genera la vista previa de nuevo.');
      }

      const ruleId = await this.saveRule(tx, change, c.after, userId);
      const batchId = randomUUID();

      for (const item of c.plan.changes) {
        await tx.product.update({
          where: { id: item.productId },
          data: {
            costNet: item.after.costNet,
            costWithIva: item.after.costWithIva,
            salePrice: item.after.salePrice,
            profitAmount: item.after.profitAmount,
            profitPct: item.after.profitPct,
          },
        });
      }

      const history = c.plan.changes
        .filter((item) => item.priceChanged)
        .map((item) => ({
          productId: item.productId,
          batchId,
          source: 'RULE_CHANGE',
          ruleId,
          oldValues: JSON.stringify({ salePrice: item.beforeSalePrice }),
          newValues: JSON.stringify({
            salePrice: item.after.salePrice,
            costNet: item.after.costNet,
            costWithIva: item.after.costWithIva,
            profitAmount: item.after.profitAmount,
            profitPct: item.after.profitPct,
          }),
          userId,
        }));
      for (let i = 0; i < history.length; i += HISTORY_CHUNK) {
        await tx.priceHistory.createMany({ data: history.slice(i, i + HISTORY_CHUNK) });
      }

      await this.audit.log(
        {
          entity: 'PricingRule',
          entityId: ruleId ?? 'RECALCULATE',
          action: 'UPDATE',
          userId,
          ip,
          changes: { change, batchId, productsRecalculated: c.plan.changes.length, pricesChanged: history.length },
        },
        tx,
      );

      return {
        batchId,
        productsRecalculated: c.plan.changes.length,
        pricesChanged: history.length,
        skippedCount: c.plan.skipped.length,
      };
    }, TX_OPTIONS);
  }

  /** The whole configuration as one set (reused by the inventory services to price products). */
  async loadRuleSet(db: Db): Promise<RuleSet> {
    const rows = await db.pricingRule.findMany();
    const general = rows.find((r) => r.supplierId === null && r.categoryId === null);
    if (!general) throw new NotFoundException('No existe la configuración general de precios (ejecuta el seed)');

    const rules: RuleSet = { general: this.toGeneral(general), supplierDiscounts: {}, categoryMargins: {} };
    for (const row of rows) {
      if (row.supplierId && !row.categoryId && row.discountPct !== null) rules.supplierDiscounts[row.supplierId] = row.discountPct;
      else if (row.categoryId && !row.supplierId && row.marginPct !== null) rules.categoryMargins[row.categoryId] = row.marginPct;
    }
    return rules;
  }

  // ---------- Internals ----------

  private labelOf(c: Computation, productId: string): ProductLabel {
    return c.labelById.get(productId) ?? { sku: productId, brand: '', ref: '', application: '', category: '', supplier: null };
  }

  private toGeneral(row: { ivaPct: number | null; roundingRule: string | null; marginPct: number | null }): GeneralPricing {
    const rounding = row.roundingRule as RoundingRule | null;
    if (row.ivaPct === null || row.marginPct === null || rounding === null || !ROUNDING_RULES.includes(rounding)) {
      throw new NotFoundException('La configuración general de precios está incompleta (IVA, utilidad o redondeo)');
    }
    return { ivaPct: row.ivaPct, roundingRule: rounding, marginPct: row.marginPct };
  }

  private async compute(db: Db, change: RuleChange): Promise<Computation> {
    await this.assertTargetExists(db, change);

    const before = await this.loadRuleSet(db);
    const after = applyChangeToRuleSet(before, change);

    const rows = await db.product.findMany({ where: this.scopeWhere(scopeOfChange(change)), select: PRODUCT_SELECT });
    const plan = planRuleChange(rows.map(toPlanProduct), before, after, { force: change.type === 'RECALCULATE' });

    return {
      after,
      plan,
      labelById: new Map(rows.map((r) => [r.id, productLabel(r)])),
      hash: this.hashPlan(change, plan),
    };
  }

  /** Fingerprint of "this exact change producing these exact prices". */
  private hashPlan(change: RuleChange, plan: RuleChangePlan): string {
    const rows = plan.changes.map((c) => `${c.productId}:${c.after.salePrice}`).sort();
    return createHash('sha256').update(JSON.stringify({ change, rows })).digest('hex');
  }

  private scopeWhere(scope: ChangeScope): Prisma.ProductWhereInput {
    switch (scope.type) {
      case 'ALL':
        return {};
      case 'SUPPLIER':
        return { supplierId: scope.id };
      case 'CATEGORY':
        return { categoryId: scope.id };
    }
  }

  private async assertTargetExists(db: Db, change: RuleChange): Promise<void> {
    if (change.type === 'SUPPLIER' && !(await db.supplier.findUnique({ where: { id: change.id }, select: { id: true } }))) {
      throw new NotFoundException('Proveedor no encontrado');
    }
    if (change.type === 'CATEGORY' && !(await db.category.findUnique({ where: { id: change.id }, select: { id: true } }))) {
      throw new NotFoundException('Categoría no encontrada');
    }
  }

  /** Persists the new value; returns the id of the saved rule (null when nothing is stored). */
  private async saveRule(db: Db, change: RuleChange, after: RuleSet, userId: string): Promise<string | null> {
    switch (change.type) {
      case 'RECALCULATE':
        return null;
      case 'GENERAL': {
        const existing = await db.pricingRule.findFirst({ where: GENERAL_WHERE });
        if (!existing) throw new NotFoundException('No existe la configuración general de precios');
        const { ivaPct, roundingRule, marginPct } = after.general;
        await db.pricingRule.update({ where: { id: existing.id }, data: { ivaPct, roundingRule, marginPct, updatedBy: userId } });
        return existing.id;
      }
      case 'CATEGORY':
        return this.upsertLevel(db, { supplierId: null, categoryId: change.id }, change.marginPct === null ? null : { marginPct: change.marginPct }, userId);
      case 'SUPPLIER':
        return this.upsertLevel(
          db,
          { supplierId: change.id, categoryId: null },
          change.discountPct === null ? null : { discountPct: change.discountPct },
          userId,
        );
    }
  }

  /** A category or supplier level: created/updated with its single value, or deleted when the value is removed. */
  private async upsertLevel(
    db: Db,
    where: { supplierId: string | null; categoryId: string | null },
    value: { marginPct: number } | { discountPct: number } | null,
    userId: string,
  ): Promise<string | null> {
    const existing = await db.pricingRule.findFirst({ where });
    if (value === null) {
      if (!existing) return null;
      await db.pricingRule.delete({ where: { id: existing.id } });
      return existing.id;
    }
    const data = { ...value, updatedBy: userId };
    const saved = existing
      ? await db.pricingRule.update({ where: { id: existing.id }, data, select: { id: true } })
      : await db.pricingRule.create({ data: { ...where, ...data }, select: { id: true } });
    return saved.id;
  }
}
