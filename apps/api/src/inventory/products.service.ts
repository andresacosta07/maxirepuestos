import { ConflictException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  buildSearchText,
  formatSku,
  missingPlacement,
  normalizeKey,
  searchTerms,
  type PaginationQuery,
  type PlacementRule,
  type ProductCreateInput,
  type ProductFilter,
  type PriceHistoryListQuery,
  type ProductListQuery,
  type ProductUpdateInput,
} from '@maxi/shared';
import { ActorService } from '../auth/actor.service';
import { AuditService } from '../audit/audit.service';
import { dayRange } from '../common/day-range';
import { guarded } from '../common/prisma-errors';
import { PricingService } from '../pricing/pricing.service';
import { PrismaService } from '../prisma/prisma.service';
import { buildProductWhere, changedFields, priceColumns, priceOrFail, productRefs } from './product-helpers';
import { revalueOpenLots } from './stock-lots';
import { PRODUCT_SELECT, serializeProduct } from './product-serializer';
import { StockService } from './stock.service';

type Tx = Prisma.TransactionClient;

const DUPLICATE_PRODUCT = 'Ya existe un producto con esa categoría, marca y referencia, o con ese código de barras';
const DEFAULT_TARGET_STOCK = 2;

interface RefNames {
  /** What the category requires about position / side. */
  placement: PlacementRule;
  categoryName: string;
  brandName: string;
  supplierName: string | null;
  positionName: string | null;
  sideName: string | null;
}

/** The catalog rows a product points to. */
interface Refs {
  categoryId: string;
  brandId: string;
  supplierId: string | null;
  positionId: string | null;
  sideId: string | null;
  locationIds: string[];
}

@Injectable()
export class ProductsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly actor: ActorService,
    private readonly pricing: PricingService,
    private readonly stock: StockService,
  ) {}

  // ---------- Reading ----------

  async list(query: ProductListQuery) {
    const where = buildProductWhere(query, productRefs(this.prisma));
    const dir = query.dir;
    const primary: Prisma.ProductOrderByWithRelationInput =
      query.sort === 'category'
        ? { category: { name: dir } }
        : query.sort === 'brand'
          ? { brand: { name: dir } }
          : query.sort === 'supplier'
            ? { supplier: { name: dir } }
            : { [query.sort]: dir };

    const [rows, total] = await Promise.all([
      this.prisma.product.findMany({
        where,
        orderBy: [primary, { sku: 'asc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select: PRODUCT_SELECT,
      }),
      this.prisma.product.count({ where }),
    ]);
    return { items: rows.map(serializeProduct), total, page: query.page, pageSize: query.pageSize };
  }

  /** All rows of a filter, for the Excel export. */
  async listAll(filter: ProductFilter) {
    const rows = await this.prisma.product.findMany({
      where: buildProductWhere(filter, productRefs(this.prisma)),
      orderBy: { sku: 'asc' },
      select: PRODUCT_SELECT,
    });
    return rows.map(serializeProduct);
  }

  async detail(id: string) {
    const row = await this.prisma.product.findUnique({ where: { id }, select: PRODUCT_SELECT });
    if (!row) throw new NotFoundException('Producto no encontrado');
    const resolved = await this.pricing.resolveProduct(id);
    return {
      ...serializeProduct(row),
      // The values that apply to this product and where its margin comes from (null when it cannot be priced).
      pricingResolved: { values: resolved.resolved, error: resolved.error },
    };
  }

  /** Price history of one product (used by its detail screen). */
  priceHistory(id: string, query: PaginationQuery) {
    return this.priceHistoryList({ ...query, productId: id });
  }

  /** Price history of everything, newest first, filtered by product text, origin and dates. */
  async priceHistoryList(query: PriceHistoryListQuery) {
    const range = dayRange(query.from, query.to);
    const terms = searchTerms(query.q ?? '');
    const where: Prisma.PriceHistoryWhereInput = {
      ...(query.productId && { productId: query.productId }),
      ...(query.source && { source: query.source }),
      ...(range && { createdAt: range }),
      ...(terms.length > 0 && { product: { AND: terms.map((term) => ({ searchText: { contains: term } })) } }),
    };
    const [rows, total] = await Promise.all([
      this.prisma.priceHistory.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select: {
          id: true,
          source: true,
          batchId: true,
          oldValues: true,
          newValues: true,
          createdAt: true,
          user: { select: { name: true } },
          product: {
            select: {
              id: true,
              sku: true,
              manufacturerRef: true,
              applicationText: true,
              brand: { select: { name: true } },
              category: { select: { name: true } },
              position: { select: { name: true } },
              side: { select: { name: true } },
            },
          },
        },
      }),
      this.prisma.priceHistory.count({ where }),
    ]);
    return {
      items: rows.map((r) => ({
        id: r.id,
        source: r.source,
        batchId: r.batchId,
        product: {
          id: r.product.id,
          sku: r.product.sku,
          brand: r.product.brand.name,
          ref: r.product.manufacturerRef,
          category: r.product.category.name,
          application: r.product.applicationText,
          position: r.product.position?.name ?? null,
          side: r.product.side?.name ?? null,
        },
        oldValues: JSON.parse(r.oldValues) as unknown,
        newValues: JSON.parse(r.newValues) as unknown,
        user: r.user.name,
        createdAt: r.createdAt.toISOString(),
      })),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  // ---------- Writing ----------

  async create(input: ProductCreateInput, ip?: string) {
    const userId = await this.actor.getId();
    return guarded(
      () =>
        this.prisma.$transaction(async (tx) => {
          const names = await this.assertRefs(tx, {
            categoryId: input.categoryId,
            brandId: input.brandId,
            supplierId: input.supplierId ?? null,
            positionId: input.positionId ?? null,
            sideId: input.sideId ?? null,
            locationIds: input.locationIds ?? [],
          });
          this.assertPlacement(names.placement, { positionId: input.positionId, sideId: input.sideId });
          const sku = await this.nextSku(tx, input.categoryId);
          await this.assertNoDuplicate(tx, {
            categoryId: input.categoryId,
            brandId: input.brandId,
            supplierId: input.supplierId ?? null,
            ref: input.manufacturerRef,
          });
          const stockMin = input.stockMin ?? 1;
          const targetStock = input.targetStock ?? Math.max(DEFAULT_TARGET_STOCK, stockMin);
          this.assertTarget(stockMin, targetStock);
          const ownMarginPct = input.marginPct ?? null;
          const rules = await this.pricing.loadRuleSet(tx);
          const price = priceOrFail(
            { id: 'new', supplierId: input.supplierId ?? null, categoryId: input.categoryId, costGross: input.costGross ?? null, ownMarginPct },
            rules,
          );

          const product = await tx.product.create({
            data: {
              sku,
              barcode: input.barcode ?? null,
              categoryId: input.categoryId,
              brandId: input.brandId,
              supplierId: input.supplierId ?? null,
              manufacturerRef: input.manufacturerRef,
              refKey: normalizeKey(input.manufacturerRef),
              applicationText: input.applicationText,
              positionId: input.positionId ?? null,
              sideId: input.sideId ?? null,
              costGross: input.costGross ?? null,
              marginPct: ownMarginPct,
              ...priceColumns(price),
              stockMin,
              targetStock,
              fiscalBook: input.fiscalBook ?? false,
              searchText: this.searchTextFor(sku, names, input),
              locations: { create: (input.locationIds ?? []).map((locationId, i) => ({ locationId, isPrimary: i === 0 })) },
            },
            select: { id: true },
          });

          if (input.initialStock) {
            await this.stock.applyMovement(tx, {
              productId: product.id,
              type: 'INITIAL',
              quantity: input.initialStock,
              reason: 'Inventario inicial',
              userId,
            });
          }
          await tx.priceHistory.create({
            data: {
              productId: product.id,
              source: 'INITIAL',
              oldValues: JSON.stringify({}),
              newValues: JSON.stringify({ salePrice: price.salePrice, costNet: price.costNet }),
              userId,
            },
          });
          await this.audit.log({ entity: 'Product', entityId: product.id, action: 'CREATE', userId, ip, changes: { sku, input } }, tx);
          return this.readOne(tx, product.id);
        }),
      DUPLICATE_PRODUCT,
    );
  }

  async update(id: string, input: ProductUpdateInput, ip?: string) {
    const userId = await this.actor.getId();
    return guarded(
      () =>
        this.prisma.$transaction(async (tx) => {
          const current = await tx.product.findUnique({ where: { id }, select: PRODUCT_SELECT });
          if (!current) throw new NotFoundException('Producto no encontrado');

          const categoryId = input.categoryId ?? current.categoryId;
          const categoryChanged = categoryId !== current.categoryId;
          const brandId = input.brandId ?? current.brandId;
          const supplierId = input.supplierId !== undefined ? input.supplierId : current.supplierId;
          const locationIds = input.locationIds ?? current.locations.map((l) => l.location.id);
          const positionId = input.positionId !== undefined ? input.positionId : current.positionId;
          const sideId = input.sideId !== undefined ? input.sideId : current.sideId;
          const names = await this.assertRefs(
            tx,
            { categoryId, brandId, supplierId, positionId, sideId, locationIds },
            current,
            current.locations.map((l) => l.location.id),
          );
          // Only when the edit touches them: an old product without position can still change its price.
          // Al cambiar de categoría se exige lo que pide la NUEVA (posición y lado).
          if (categoryChanged || input.positionId !== undefined || input.sideId !== undefined) this.assertPlacement(names.placement, { positionId, sideId });

          const ownMarginPct = input.marginPct !== undefined ? input.marginPct : current.marginPct;
          const costGross = input.costGross !== undefined ? input.costGross : current.costGross;
          // Con la categoría nueva cambia la utilidad que hereda el producto (si no tiene utilidad propia).
          const price = priceOrFail({ id, supplierId, categoryId, costGross, ownMarginPct }, await this.pricing.loadRuleSet(tx));

          const manufacturerRef = input.manufacturerRef ?? current.manufacturerRef;
          const identityTouched = categoryChanged || input.brandId !== undefined || input.supplierId !== undefined || input.manufacturerRef !== undefined;
          await this.assertNoDuplicate(tx, {
            categoryId,
            brandId,
            supplierId,
            ref: manufacturerRef,
            excludeId: id,
            noSupplierRule: identityTouched,
          });
          const stockMin = input.stockMin ?? current.stockMin;
          const targetStock = input.targetStock ?? current.targetStock;
          this.assertTarget(stockMin, targetStock);
          const applicationText = input.applicationText ?? current.applicationText;
          const barcode = input.barcode !== undefined ? input.barcode : current.barcode;
          // SKU nuevo con el consecutivo de la nueva categoría; el anterior deja de usarse (queda en la auditoría).
          const sku = categoryChanged ? await this.nextSku(tx, categoryId) : current.sku;

          // The columns that can change in an edit (also what the audit log compares).
          const changes = {
            sku,
            categoryId,
            brandId,
            supplierId,
            manufacturerRef,
            applicationText,
            positionId,
            sideId,
            barcode,
            costGross,
            marginPct: ownMarginPct,
            ...priceColumns(price),
            stockMin,
            targetStock,
            fiscalBook: input.fiscalBook ?? current.fiscalBook,
            isActive: input.isActive ?? current.isActive,
          };
          await tx.product.update({
            where: { id },
            data: {
              ...changes,
              refKey: normalizeKey(manufacturerRef),
              searchText: this.searchTextFor(sku, names, { manufacturerRef, applicationText, barcode }),
            },
          });

          // Corregir el precio bruto a mano (o por importación) es corregir el costo de lo que hay en stock: los lotes con unidades
          // toman el costo nuevo, y así el precio de venta (que sigue al lote más caro) queda igual a lo que se escribió.
          if (costGross !== current.costGross) {
            await revalueOpenLots(tx, id, { costGross, costNet: price.costNet, costWithIva: price.costWithIva });
          }

          if (input.locationIds) {
            await tx.productLocation.deleteMany({ where: { productId: id } });
            await tx.productLocation.createMany({
              data: input.locationIds.map((locationId, i) => ({ productId: id, locationId, isPrimary: i === 0 })),
            });
          }

          if (price.salePrice !== current.salePrice || price.costNet !== current.costNet) {
            await tx.priceHistory.create({
              data: {
                productId: id,
                source: 'DIRECT_EDIT',
                oldValues: JSON.stringify({ salePrice: current.salePrice, costNet: current.costNet }),
                newValues: JSON.stringify({ salePrice: price.salePrice, costNet: price.costNet }),
                userId,
              },
            });
          }

          const before = Object.fromEntries(Object.keys(changes).map((key) => [key, current[key as keyof typeof current]]));
          await this.audit.log({ entity: 'Product', entityId: id, action: 'UPDATE', userId, ip, changes: changedFields(before, changes) }, tx);
          return this.readOne(tx, id);
        }),
      DUPLICATE_PRODUCT,
    );
  }

  /** Soft delete: the product keeps its kardex and history. */
  // ---------- Internals ----------

  private async readOne(tx: Tx, id: string) {
    const row = await tx.product.findUniqueOrThrow({ where: { id }, select: PRODUCT_SELECT });
    return serializeProduct(row);
  }

  /** Toma el siguiente consecutivo de la categoría (dentro de la transacción) y arma su SKU (AMO-000124). */
  private async nextSku(tx: Tx, categoryId: string): Promise<string> {
    const category = await tx.category.update({
      where: { id: categoryId },
      data: { skuSeq: { increment: 1 } },
      select: { skuPrefix: true, skuSeq: true },
    });
    return formatSku(category.skuPrefix, category.skuSeq);
  }

  private searchTextFor(sku: string, names: RefNames, fields: { manufacturerRef: string; applicationText: string; barcode?: string | null }): string {
    return buildSearchText([
      sku,
      names.categoryName,
      names.brandName,
      names.supplierName,
      fields.manufacturerRef,
      fields.applicationText,
      names.positionName,
      names.sideName,
      fields.barcode,
    ]);
  }

  /**
   * El mismo repuesto (categoría + marca + referencia) de OTRO proveedor es otro producto; del MISMO proveedor es un duplicado.
   * SIN proveedor no puede repetir el repuesto de NINGÚN otro producto, tenga o no proveedor (decisión del usuario 2026-11-29):
   * si no, no se sabría cuál de los dos es. `noSupplierRule` = false solo al editar un producto sin tocar marca, referencia ni
   * proveedor, para que uno viejo se siga pudiendo editar (p. ej. su precio).
   */
  private async assertNoDuplicate(
    tx: Tx,
    key: { categoryId: string; brandId: string; supplierId: string | null; ref: string; excludeId?: string; noSupplierRule?: boolean },
  ): Promise<void> {
    const anySupplier = key.supplierId === null && key.noSupplierRule !== false;
    const found = await tx.product.findFirst({
      where: {
        categoryId: key.categoryId,
        brandId: key.brandId,
        refKey: normalizeKey(key.ref),
        ...(anySupplier ? {} : { supplierId: key.supplierId }),
        ...(key.excludeId && { id: { not: key.excludeId } }),
      },
      select: { sku: true, supplier: { select: { name: true } } },
    });
    if (!found) return;
    if (anySupplier && found.supplier) {
      throw new ConflictException(`Ese repuesto ya existe con el proveedor ${found.supplier.name} (${found.sku}). Elige el proveedor o edita el existente.`);
    }
    throw new ConflictException(`Ya existe ese producto con el mismo proveedor (${found.sku})`);
  }

  private assertTarget(stockMin: number, targetStock: number): void {
    if (targetStock < stockMin) {
      throw new UnprocessableEntityException('El stock objetivo no puede ser menor que el stock mínimo');
    }
  }

  private assertPlacement(rule: PlacementRule, value: { positionId?: string | null; sideId?: string | null }): void {
    const missing = missingPlacement(rule, value);
    if (missing.length > 0) throw new UnprocessableEntityException(`Esta categoría requiere ${missing.join(' y ')}`);
  }

  /**
   * Checks that every referenced catalog row exists and is usable; returns the names used by the search text.
   * `current` = what the product already has: a deactivated item it already uses is not an error
   * (only choosing a deactivated one is).
   */
  private async assertRefs(tx: Tx, refs: Refs, current?: Omit<Refs, 'locationIds'>, currentLocationIds: readonly string[] = []): Promise<RefNames> {
    const [category, brand, supplier, position, side] = await Promise.all([
      tx.category.findUnique({ where: { id: refs.categoryId }, select: { name: true, isActive: true, requiresPosition: true, requiresSide: true } }),
      tx.brand.findUnique({ where: { id: refs.brandId }, select: { name: true, isActive: true } }),
      refs.supplierId ? tx.supplier.findUnique({ where: { id: refs.supplierId }, select: { name: true, isActive: true } }) : null,
      refs.positionId ? tx.position.findUnique({ where: { id: refs.positionId }, select: { name: true, isActive: true } }) : null,
      refs.sideId ? tx.side.findUnique({ where: { id: refs.sideId }, select: { name: true, isActive: true } }) : null,
    ]);
    const usable = (row: { isActive: boolean } | null, id: string | null, currentId: string | null | undefined): boolean =>
      row !== null && (row.isActive || (id !== null && id === currentId));

    if (!category || !usable(category, refs.categoryId, current?.categoryId)) throw new UnprocessableEntityException('La categoría no existe o está inactiva');
    if (!brand || !usable(brand, refs.brandId, current?.brandId)) throw new UnprocessableEntityException('La marca no existe o está inactiva');
    if (refs.supplierId && !usable(supplier, refs.supplierId, current?.supplierId))
      throw new UnprocessableEntityException('El proveedor no existe o está inactivo');
    if (refs.positionId && !usable(position, refs.positionId, current?.positionId))
      throw new UnprocessableEntityException('La posición no existe o está inactiva');
    if (refs.sideId && !usable(side, refs.sideId, current?.sideId)) throw new UnprocessableEntityException('El lado no existe o está inactivo');

    const uniqueLocations = new Set(refs.locationIds);
    if (uniqueLocations.size !== refs.locationIds.length) throw new UnprocessableEntityException('Hay ubicaciones repetidas');
    if (uniqueLocations.size > 0) {
      const found = await tx.location.findMany({ where: { id: { in: [...uniqueLocations] } }, select: { id: true, isActive: true } });
      if (found.length !== uniqueLocations.size) throw new UnprocessableEntityException('Alguna ubicación no existe');
      if (found.some((l) => !l.isActive && !currentLocationIds.includes(l.id))) throw new UnprocessableEntityException('Alguna ubicación está inactiva');
    }
    return {
      placement: { requiresPosition: category.requiresPosition, requiresSide: category.requiresSide },
      categoryName: category.name,
      brandName: brand.name,
      supplierName: supplier?.name ?? null,
      positionName: position?.name ?? null,
      sideName: side?.name ?? null,
    };
  }
}
