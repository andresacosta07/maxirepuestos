import { ConflictException, HttpException, Injectable, Logger, UnprocessableEntityException } from '@nestjs/common';
import {
  listKey,
  missingPlacement,
  toUpper,
  normalizeKey,
  parseImportRow,
  productChanges,
  productDetail,
  productName,
  type EditableSnapshot,
  type FieldChange,
  type ImportRow,
  type ProductCreateInput,
  type ProductFilter,
  type ProductUpdateInput,
  type RawRow,
} from '@maxi/shared';
import { ActorService } from '../auth/actor.service';
import { AuditService } from '../audit/audit.service';
import { CatalogsService } from '../catalogs/catalogs.service';
import { DATABASE_BUSY_MESSAGE, describeError, isDatabaseBusy } from '../common/unexpected-error.filter';
import { priceOrFail } from '../inventory/product-helpers';
import { ProductsService } from '../inventory/products.service';
import { StockService } from '../inventory/stock.service';
import { PricingService } from '../pricing/pricing.service';
import { PrismaService } from '../prisma/prisma.service';
import { buildErrorReport, buildTemplate, readImportFile, type EditRow, type RowIssue } from './xlsx-io';

const MAX_LISTED = 100;
const SAMPLE_SIZE = 15;
/** Cuántos productos con cambios se muestran en la vista previa (el resto se cuenta). */
const MAX_CHANGES_LISTED = 300;
/** Campos que mueven el precio de venta. */
const PRICE_FIELDS = new Set(['costGross', 'marginPct', 'supplier']);
const IMPORT_REASON = 'Importación';

interface PlannedRow {
  rowNumber: number;
  cells: RawRow;
  /** UNCHANGED = la fila es igual a lo que el producto ya tiene: no se guarda (2026-12-12). */
  action: 'CREATE' | 'UPDATE' | 'UNCHANGED';
  row: ImportRow;
  categoryId: string;
  positionId?: string;
  sideId?: string;
  productId?: string;
  salePrice: number;
  /** Producto existente: lo que cambia, campo por campo, y cómo estaba. */
  changes: FieldChange[];
  existing?: { sku: string; name: string; detail: string; salePrice: number; stockOnHand: number };
}

interface NamedItem {
  id: string;
  isActive: boolean;
}

/** Matches a typed value with a list (position / side); an empty value or "NA" means "none". */
function matchListItem(items: Map<string, NamedItem>, value: string | undefined, column: string, problems: string[]): string | undefined {
  const key = value ? listKey(value) : '';
  if (!key) return undefined;
  const item = items.get(key);
  if (!item) problems.push(`${column}: "${value}" no está en la lista. Agrégalo en Configuración o elige uno de la lista.`);
  else if (!item.isActive) problems.push(`${column}: "${value}" está inactivo`);
  return item?.id;
}

interface Plan {
  totalRows: number;
  planned: PlannedRow[];
  issues: RowIssue[];
  newBrands: string[];

  newLocations: string[];
  ignoredColumns: string[];
  legacy: boolean;
  sheets: string[];
  skippedBlankRows: number;
}

/** El «repuesto» de una fila: categoría + marca + referencia, normalizados (mayúsculas, tildes y espacios no cuentan). */
const partKey = (category: string, brand: string, ref: string): string => `${normalizeKey(category)}|${normalizeKey(brand)}|${normalizeKey(ref)}`;

/** Las filas del archivo que traen PROVEEDOR, agrupadas por repuesto (en el orden del archivo). */
function supplierRowsOf(rows: ReadonlyArray<{ rowNumber: number; cells: Parameters<typeof parseImportRow>[0] }>) {
  const byPart = new Map<string, Array<{ rowNumber: number; supplier: string }>>();
  for (const { rowNumber, cells } of rows) {
    const parsed = parseImportRow(cells);
    if (!parsed.ok || !parsed.value.supplier) continue;
    const key = partKey(parsed.value.category, parsed.value.brand, parsed.value.ref);
    byPart.set(key, [...(byPart.get(key) ?? []), { rowNumber, supplier: parsed.value.supplier }]);
  }
  return byPart;
}

interface CatalogNames {
  category: Map<string, string>;
  brand: Map<string, string>;
  supplier: Map<string, string>;
  position: Map<string, string>;
  side: Map<string, string>;
}

interface ExistingProduct {
  brandId: string;
  supplierId: string | null;
  manufacturerRef: string;
  applicationText: string;
  positionId: string | null;
  sideId: string | null;
  stockMin: number;
  targetStock: number;
  barcode: string | null;
  costGross: number | null;
  marginPct: number | null;
  fiscalBook: boolean;
  locations: Array<{ location: { code: string } }>;
}

/** Lo que el producto tiene hoy, en los mismos términos que el Excel. */
function snapshotOf(p: ExistingProduct, names: CatalogNames): EditableSnapshot {
  return {
    supplier: p.supplierId ? (names.supplier.get(p.supplierId) ?? null) : null,
    brand: names.brand.get(p.brandId) ?? '',
    ref: p.manufacturerRef,
    application: p.applicationText,
    position: p.positionId ? (names.position.get(p.positionId) ?? null) : null,
    side: p.sideId ? (names.side.get(p.sideId) ?? null) : null,
    locations: p.locations.map((l) => l.location.code),
    stockMin: p.stockMin,
    targetStock: p.targetStock,
    barcode: p.barcode,
    costGross: p.costGross,
    marginPct: p.marginPct,
    fiscalBook: p.fiscalBook,
  };
}

/**
 * Lo que la fila escribe. Una celda vacía NO cambia el campo (proveedor, posición, lado, ubicaciones, mínimo, objetivo, código de
 * barras, libro fiscal), salvo UTILIDAD %: vacía = el producto sigue la utilidad de la configuración.
 */
function rowSnapshot(row: ImportRow, ids: { positionId?: string; sideId?: string }, names: CatalogNames): Partial<EditableSnapshot> {
  return {
    brand: toUpper(row.brand),
    ref: toUpper(row.ref),
    application: toUpper(row.application),
    costGross: row.costGross,
    marginPct: row.marginPct ?? null,
    ...(row.supplier && { supplier: row.supplier }),
    ...(ids.positionId && { position: names.position.get(ids.positionId) ?? null }),
    ...(ids.sideId && { side: names.side.get(ids.sideId) ?? null }),
    ...(row.locations.length > 0 && { locations: row.locations.map(toUpper) }),
    ...(row.stockMin !== undefined && { stockMin: row.stockMin }),
    ...(row.targetStock !== undefined && { targetStock: row.targetStock }),
    ...(row.barcode && { barcode: row.barcode }),
    ...(row.fiscalBook !== undefined && { fiscalBook: row.fiscalBook }),
  };
}

function messageOf(error: HttpException): string {
  const response = error.getResponse();
  if (typeof response === 'string') return response;
  const message = (response as { message?: unknown }).message;
  return typeof message === 'string' ? message : error.message;
}

@Injectable()
export class ImportsService {
  private readonly logger = new Logger('Importación');

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly actor: ActorService,
    private readonly catalogs: CatalogsService,
    private readonly products: ProductsService,
    private readonly stock: StockService,
    private readonly pricing: PricingService,
  ) {}

  async template(): Promise<Buffer> {
    return buildTemplate(await this.templateLists());
  }

  /**
   * El Excel PARA EDITAR (2026-12-12, decisión del usuario): la plantilla llena con los productos del filtro (los mismos filtros
   * del inventario), lista para cambiar lo que se quiera y volver a subir. El SKU identifica cada producto.
   */
  async editFile(filter: ProductFilter): Promise<Buffer> {
    const products = await this.products.listAll(filter);
    const rows: EditRow[] = products.map((p) => ({
      sku: p.sku,
      category: p.category.name,
      supplier: p.supplier?.name ?? null,
      brand: p.brand.name,
      ref: p.manufacturerRef,
      application: p.applicationText,
      position: p.position?.name ?? null,
      side: p.side?.name ?? null,
      locations: p.locations.map((l) => l.code).join(', '),
      quantity: p.stockOnHand,
      stockMin: p.stockMin,
      targetStock: p.targetStock,
      barcode: p.barcode,
      costGross: p.costGross,
      // Vacía = sigue la utilidad de la configuración; con valor = la utilidad propia (si se borra, deja de tenerla).
      marginPct: p.ownMarginPct,
      fiscalBook: p.fiscalBook ? 'SI' : 'NO',
      salePrice: p.salePrice,
    }));
    return buildTemplate(await this.templateLists(), rows);
  }

  private async templateLists() {
    const active = { where: { isActive: true }, orderBy: { name: 'asc' }, select: { name: true } } as const;
    const [categories, positions, sides] = await Promise.all([
      this.prisma.category.findMany(active),
      this.prisma.position.findMany(active),
      this.prisma.side.findMany(active),
    ]);
    const names = (rows: { name: string }[]) => rows.map((r) => r.name);
    return { categories: names(categories), positions: names(positions), sides: names(sides) };
  }

  /** Validates the whole file and says what would happen. Nothing is saved. */
  async preview(file: unknown) {
    const plan = await this.buildPlan(file);
    const updates = plan.planned.filter((p) => p.action === 'UPDATE');
    const existing = plan.planned.filter((p) => p.existing);
    return {
      totalRows: plan.totalRows,
      validCount: plan.planned.filter((p) => p.action !== 'UNCHANGED').length,
      createCount: plan.planned.filter((p) => p.action === 'CREATE').length,
      updateCount: updates.length,
      /** Productos existentes cuya fila es igual a lo que ya tienen: no se tocan. */
      unchangedCount: plan.planned.filter((p) => p.action === 'UNCHANGED').length,
      /** Productos existentes cuya CANTIDAD es distinta de su stock (solo cambia si se marca «actualizar stock»). */
      stockDiffCount: existing.filter((p) => p.row.quantity !== p.existing?.stockOnHand).length,
      changes: updates.slice(0, MAX_CHANGES_LISTED).map((p) => this.changeOf(p)),
      changesTruncated: updates.length > MAX_CHANGES_LISTED,
      errorCount: plan.issues.length,
      newBrands: plan.newBrands,

      newLocations: plan.newLocations,
      ignoredColumns: plan.ignoredColumns,
      /** True when the file was the owner's workbook (one sheet per category) read as it is. */
      legacy: plan.legacy,
      sheets: plan.sheets,
      /** Empty rows with formulas that were skipped (only in the owner's workbook). */
      skippedBlankRows: plan.skippedBlankRows,
      errors: this.listIssues(plan.issues),
      errorsTruncated: plan.issues.length > MAX_LISTED,
      sample: plan.planned.slice(0, SAMPLE_SIZE).map((p) => ({
        row: p.rowNumber,
        action: p.action,
        brand: p.row.brand,
        ref: p.row.ref,
        quantity: p.row.quantity,
        salePrice: p.salePrice,
      })),
    };
  }

  /** Un producto que cambia, para la vista previa: qué cambia y, si toca el precio, el precio de venta nuevo. */
  private changeOf(p: PlannedRow) {
    const current = p.existing as NonNullable<PlannedRow['existing']>;
    const touchesPrice = p.changes.some((c) => PRICE_FIELDS.has(c.field));
    return {
      row: p.rowNumber,
      sku: current.sku,
      name: current.name,
      detail: current.detail,
      changes: p.changes.map(({ label, before, after }) => ({ label, before, after })),
      salePrice: touchesPrice ? { before: current.salePrice, after: p.salePrice } : null,
      // Corregir el precio bruto recalcula el costo de las unidades que ya están en stock (sus lotes).
      unitsRevalued: p.changes.some((c) => c.field === 'costGross') ? current.stockOnHand : 0,
    };
  }

  /** The rows that would not be imported, as an Excel the user can fix and upload again. */
  async errorsReport(file: unknown): Promise<Buffer> {
    const plan = await this.buildPlan(file);
    return buildErrorReport(plan.issues);
  }

  /** Imports every valid row. Invalid rows are skipped and reported. */
  async confirm(file: unknown, options: { updateStock: boolean }, ip?: string) {
    const plan = await this.buildPlan(file);
    const userId = await this.actor.getId();
    const ids = await this.ensureCatalogs(plan);

    const issues = [...plan.issues];
    let created = 0;
    let updated = 0;
    let unchanged = 0;
    let stockAdjusted = 0;
    // Cada fila se guarda por separado. Un error INESPERADO (no un problema de la fila; p. ej. la base ocupada) detiene la
    // importación en orden en vez de dejarla a medias con un error genérico (B-15): lo guardado se queda, se escribe la
    // auditoría y se avisa la fila. Volver a importar el mismo archivo es seguro: las filas se reconocen y nada se duplica.
    let stopped: { rowNumber: number; reason: string } | null = null;

    for (const item of plan.planned) {
      try {
        if (item.action === 'CREATE') {
          await this.products.create(this.toCreateInput(item, ids), ip);
          created++;
        } else {
          const productId = item.productId as string;
          // Solo se guarda lo que cambió: una fila igual a lo que hay no escribe nada (ni historial ni auditoría).
          if (item.action === 'UPDATE') {
            await this.products.update(productId, this.toUpdateInput(item, ids), ip);
            updated++;
          } else unchanged++;
          if (options.updateStock && (await this.stock.setStockTo(productId, item.row.quantity, IMPORT_REASON, ip))) stockAdjusted++;
        }
      } catch (error) {
        if (!(error instanceof HttpException)) {
          stopped = {
            rowNumber: item.rowNumber,
            reason: isDatabaseBusy(error) ? DATABASE_BUSY_MESSAGE : 'Ocurrió un error inesperado (quedó en el registro).',
          };
          this.logger.error(`Importación detenida en la fila ${item.rowNumber}: ${describeError(error).line}`);
          break;
        }
        issues.push({ rowNumber: item.rowNumber, messages: [messageOf(error)], cells: item.cells });
      }
    }

    await this.audit.log({
      entity: 'Import',
      entityId: 'PRODUCTS',
      action: 'IMPORT',
      userId,
      ip,
      changes: {
        totalRows: plan.totalRows,
        created,
        updated,
        unchanged,
        stockAdjusted,
        errors: issues.length,
        updateStock: options.updateStock,
        stoppedAtRow: stopped?.rowNumber ?? null,
      },
    });

    return {
      totalRows: plan.totalRows,
      createdCount: created,
      updatedCount: updated,
      unchangedCount: unchanged,
      stockAdjustedCount: stockAdjusted,
      errorCount: issues.length,
      newBrands: plan.newBrands,

      newLocations: plan.newLocations,
      errors: this.listIssues(issues),
      errorsTruncated: issues.length > MAX_LISTED,
      /** null = se procesaron todas las filas; si no, la fila donde se detuvo y por qué (las siguientes no se procesaron). */
      stopped,
    };
  }

  // ---------- Planning ----------

  private listIssues(issues: RowIssue[]) {
    return issues.slice(0, MAX_LISTED).map((i) => ({ row: i.rowNumber, messages: i.messages }));
  }

  private async buildPlan(file: unknown): Promise<Plan> {
    const general = await this.prisma.pricingRule.findFirst({ where: { categoryId: null, supplierId: null }, select: { marginPct: true } });
    const sheet = await readImportFile(file, { generalMargin: general?.marginPct ?? undefined });
    const [categories, brands, suppliers, positions, sides, locations, products, rules] = await Promise.all([
      this.prisma.category.findMany({ select: { id: true, name: true, nameKey: true, isActive: true, requiresPosition: true, requiresSide: true } }),
      this.prisma.brand.findMany({ select: { id: true, name: true, nameKey: true, isActive: true } }),
      this.prisma.supplier.findMany({ select: { id: true, name: true, nameKey: true, isActive: true } }),
      this.prisma.position.findMany({ select: { id: true, name: true, nameKey: true, isActive: true } }),
      this.prisma.side.findMany({ select: { id: true, name: true, nameKey: true, isActive: true } }),
      this.prisma.location.findMany({ select: { codeKey: true } }),
      this.prisma.product.findMany({
        select: {
          id: true,
          sku: true,
          categoryId: true,
          brandId: true,
          supplierId: true,
          refKey: true,
          barcode: true,
          manufacturerRef: true,
          applicationText: true,
          positionId: true,
          sideId: true,
          stockMin: true,
          targetStock: true,
          costGross: true,
          marginPct: true,
          fiscalBook: true,
          salePrice: true,
          stockOnHand: true,
          // Sin orderBy aquí: Prisma 6 entra en pánico con muchos productos («no entry found for key»); el orden no importa.
          locations: { select: { location: { select: { code: true } } } },
        },
      }),
      this.pricing.loadRuleSet(this.prisma),
    ]);

    const categoryByKey = new Map(categories.map((c) => [c.nameKey, c]));
    const brandByKey = new Map(brands.map((b) => [b.nameKey, b]));
    const supplierByKey = new Map(suppliers.map((s) => [s.nameKey, s]));
    const positionByKey = new Map(positions.map((p) => [p.nameKey, p]));
    const sideByKey = new Map(sides.map((s) => [s.nameKey, s]));
    const locationKeys = new Set(locations.map((l) => l.codeKey));
    const productBySku = new Map(products.map((p) => [p.sku, p]));
    // The same part from another supplier is another product, so the supplier is part of the identity.
    const productByIdentity = new Map(products.map((p) => [`${p.categoryId}|${p.brandId}|${p.refKey}|${p.supplierId ?? ''}`, p]));
    const barcodeOwner = new Map(products.filter((p) => p.barcode).map((p) => [p.barcode as string, p.id]));
    // Regla del usuario (2026-11-29): un repuesto SIN proveedor no puede repetir categoría + marca + referencia de ningún otro
    // producto, tenga o no proveedor. Para eso se agrupan los productos y las filas del archivo por «repuesto».
    const supplierName = new Map(suppliers.map((s) => [s.id, s.name]));
    const names = {
      category: new Map(categories.map((c) => [c.id, c.name])),
      brand: new Map(brands.map((b) => [b.id, b.name])),
      supplier: supplierName,
      position: new Map(positions.map((p) => [p.id, p.name])),
      side: new Map(sides.map((s) => [s.id, s.name])),
    };
    const productsByPart = new Map<string, typeof products>();
    for (const p of products) {
      const key = `${p.categoryId}|${p.brandId}|${p.refKey}`;
      productsByPart.set(key, [...(productsByPart.get(key) ?? []), p]);
    }
    const supplierRowsByPart = supplierRowsOf(sheet.rows);

    const planned: PlannedRow[] = [];
    const issues: RowIssue[] = [];
    const seenIdentity = new Map<string, number>();
    const adopted = new Set<string>();
    const seenBarcode = new Map<string, number>();
    const newBrands = new Map<string, string>();

    const newLocations = new Map<string, string>();

    for (const { rowNumber, cells, sheet: fromSheet } of sheet.rows) {
      // In the owner's workbook the row number alone does not say where it is: the sheet is part of the message.
      const fail = (messages: string[]) => issues.push({ rowNumber, messages: fromSheet ? messages.map((m) => `Hoja ${fromSheet}: ${m}`) : messages, cells });
      const parsed = parseImportRow(cells);
      if (!parsed.ok) {
        fail(parsed.errors);
        continue;
      }
      const row = parsed.value;
      const problems: string[] = [];

      const category = categoryByKey.get(normalizeKey(row.category));
      if (!category?.isActive) problems.push(`CATEGORÍA: "${row.category}" no existe o está inactiva. Créala primero o elige una de la lista.`);

      const brandKey = normalizeKey(row.brand);
      const brand = brandByKey.get(brandKey);
      if (brand && !brand.isActive) problems.push(`MARCA: "${row.brand}" está inactiva`);

      const supplierKey = row.supplier ? normalizeKey(row.supplier) : undefined;
      const supplier = supplierKey ? supplierByKey.get(supplierKey) : undefined;
      // Suppliers are created only in Configuración (they need e-mail, phone and representative).
      if (row.supplier && !supplier) problems.push(`PROVEEDOR: "${row.supplier}" no existe. Créalo primero en Configuración › Proveedores.`);
      else if (supplier && !supplier.isActive) problems.push(`PROVEEDOR: "${row.supplier}" está inactivo`);

      const positionId = matchListItem(positionByKey, row.position, 'POSICIÓN', problems);
      const sideId = matchListItem(sideByKey, row.side, 'LADO', problems);

      if (!category || problems.length > 0) {
        fail(problems);
        continue;
      }

      const refKey = normalizeKey(row.ref);
      // A supplier that does not exist yet cannot match an existing product.
      const supplierPart = row.supplier ? supplier?.id : '';
      let existing = row.sku
        ? productBySku.get(row.sku)
        : brand && supplierPart !== undefined
          ? productByIdentity.get(`${category.id}|${brand.id}|${refKey}|${supplierPart}`)
          : undefined;
      // A product that still has no supplier is completed (not duplicated) when the file names its supplier.
      // Each such product can be completed by one row only; another supplier for the same part becomes a new product.
      if (!existing && !row.sku && row.supplier && brand) {
        const unassigned = productByIdentity.get(`${category.id}|${brand.id}|${refKey}|`);
        if (unassigned && !adopted.has(unassigned.id)) {
          existing = unassigned;
          adopted.add(unassigned.id);
        }
      }
      // A new product must have what its category requires (position / side); existing products are not forced.
      if (!existing && !row.sku) {
        const missing = missingPlacement(category, { positionId, sideId });
        if (missing.length > 0)
          problems.push(`${missing.map((m) => (m === 'la posición' ? 'POSICIÓN' : 'LADO')).join(' y ')}: es obligatorio para la categoría ${category.name}`);
      }
      // Un repuesto NUEVO sin proveedor no puede repetir otro producto (de la base o de otra fila con proveedor): no se sabría cuál es.
      if (!existing && !row.sku && !row.supplier) {
        const others = brand ? (productsByPart.get(`${category.id}|${brand.id}|${refKey}`) ?? []) : [];
        const withSupplier = others.filter((p) => p.supplierId !== null);
        if (withSupplier.length > 0) {
          const names = withSupplier.map((p) => `${supplierName.get(p.supplierId as string) ?? '?'} (${p.sku})`).join(', ');
          problems.push(`Ese repuesto ya existe con el proveedor ${names}: escribe el PROVEEDOR en esta fila`);
        }
        const sameInFile = supplierRowsByPart.get(partKey(row.category, row.brand, row.ref))?.[0];
        if (sameInFile)
          problems.push(
            `Este repuesto también está en la fila ${sameInFile.rowNumber} con el proveedor ${sameInFile.supplier}: escribe el PROVEEDOR en esta fila`,
          );
      }
      if (row.sku && !existing) problems.push(`SKU: "${row.sku}" no existe. Déjalo vacío para crear un producto nuevo.`);
      if (existing && existing.categoryId !== category.id) {
        problems.push(`SKU: "${row.sku}" pertenece a otra categoría`);
        existing = undefined;
      }

      const identity = existing ? `id:${existing.id}` : `new:${category.id}|${brandKey}|${refKey}|${supplierKey ?? ''}`;
      const firstRow = seenIdentity.get(identity);
      if (firstRow !== undefined) problems.push(`Fila repetida: es el mismo producto de la fila ${firstRow}`);
      else seenIdentity.set(identity, rowNumber);

      if (row.barcode) {
        const owner = barcodeOwner.get(row.barcode);
        const sameCodeRow = seenBarcode.get(row.barcode);
        if (owner && owner !== existing?.id) problems.push(`CÓDIGO DE BARRAS: "${row.barcode}" ya lo usa otro producto`);
        else if (sameCodeRow !== undefined) problems.push(`CÓDIGO DE BARRAS: "${row.barcode}" está repetido en la fila ${sameCodeRow}`);
        else seenBarcode.set(row.barcode, rowNumber);
      }

      // Un producto existente sin PROVEEDOR en la fila conserva el suyo (y su descuento).
      const salePrice = this.checkPrice(row, category.id, supplier?.id ?? existing?.supplierId ?? null, rules, problems);
      if (problems.length > 0) {
        fail(problems);
        continue;
      }

      if (!brand) newBrands.set(brandKey, row.brand);
      for (const code of row.locations) if (!locationKeys.has(normalizeKey(code))) newLocations.set(normalizeKey(code), code);

      const changes = existing ? productChanges(snapshotOf(existing, names), rowSnapshot(row, { positionId, sideId }, names)) : [];
      planned.push({
        rowNumber,
        cells,
        action: !existing ? 'CREATE' : changes.length > 0 ? 'UPDATE' : 'UNCHANGED',
        row,
        categoryId: category.id,
        positionId,
        sideId,
        productId: existing?.id,
        salePrice,
        changes,
        ...(existing && {
          existing: {
            sku: existing.sku,
            name: productName({ category: category.name, application: existing.applicationText }),
            detail: productDetail({
              brand: names.brand.get(existing.brandId) ?? '',
              ref: existing.manufacturerRef,
              position: existing.positionId ? names.position.get(existing.positionId) : undefined,
              side: existing.sideId ? names.side.get(existing.sideId) : undefined,
            }),
            salePrice: existing.salePrice,
            stockOnHand: existing.stockOnHand,
          },
        }),
      });
    }

    return {
      totalRows: sheet.rows.length,
      planned,
      issues,
      newBrands: [...newBrands.values()],

      newLocations: [...newLocations.values()],
      ignoredColumns: sheet.ignoredColumns,
      legacy: sheet.legacy,
      sheets: sheet.sheets,
      skippedBlankRows: sheet.skippedBlankRows ?? 0,
    };
  }

  /** Runs the pricing engine on the row, so a price that cannot be calculated is reported before importing. */
  private checkPrice(
    row: ImportRow,
    categoryId: string,
    supplierId: string | null,
    rules: Awaited<ReturnType<PricingService['loadRuleSet']>>,
    problems: string[],
  ): number {
    try {
      const price = priceOrFail({ id: 'import', supplierId, categoryId, costGross: row.costGross, ownMarginPct: row.marginPct ?? null }, rules);
      return price.salePrice;
    } catch (error) {
      if (!(error instanceof UnprocessableEntityException)) throw error;
      problems.push(`PRECIO: ${messageOf(error)}`);
      return 0;
    }
  }

  // ---------- Applying ----------

  /** Creates the brands, suppliers and locations that do not exist yet; returns every id by normalized name. */
  private async ensureCatalogs(plan: Plan) {
    await this.createMissing('brands', plan.newBrands, (name) => ({ name }));

    await this.createMissing('locations', plan.newLocations, (code) => ({ code }));

    const [brands, suppliers, locations] = await Promise.all([
      this.prisma.brand.findMany({ select: { id: true, nameKey: true } }),
      this.prisma.supplier.findMany({ select: { id: true, nameKey: true } }),
      this.prisma.location.findMany({ select: { id: true, codeKey: true } }),
    ]);
    return {
      brand: new Map(brands.map((b) => [b.nameKey, b.id])),
      supplier: new Map(suppliers.map((s) => [s.nameKey, s.id])),
      location: new Map(locations.map((l) => [l.codeKey, l.id])),
    };
  }

  private async createMissing(kind: 'brands' | 'locations', names: string[], body: (name: string) => object) {
    for (const name of names) {
      try {
        await this.catalogs.create(kind, body(name));
      } catch (error) {
        if (!(error instanceof ConflictException)) throw error; // created meanwhile by someone else
      }
    }
  }

  private toCreateInput(item: PlannedRow, ids: Awaited<ReturnType<ImportsService['ensureCatalogs']>>): ProductCreateInput {
    const { row } = item;
    return {
      categoryId: item.categoryId,
      brandId: ids.brand.get(normalizeKey(row.brand)) as string,
      ...(row.supplier && { supplierId: ids.supplier.get(normalizeKey(row.supplier)) }),
      manufacturerRef: toUpper(row.ref),
      applicationText: toUpper(row.application),
      ...(item.positionId && { positionId: item.positionId }),
      ...(item.sideId && { sideId: item.sideId }),
      ...(row.barcode && { barcode: row.barcode }),
      locationIds: row.locations.map((code) => ids.location.get(normalizeKey(code)) as string),
      costGross: row.costGross,
      ...(row.marginPct !== undefined && { marginPct: row.marginPct }),
      ...(row.stockMin !== undefined && { stockMin: row.stockMin }),
      ...(row.targetStock !== undefined && { targetStock: row.targetStock }),
      // Blank LIBRO FISCAL = it does not go to the book.
      fiscalBook: row.fiscalBook ?? false,
      initialStock: row.quantity,
    };
  }

  /**
   * Solo los campos que cambiaron (2026-12-12): lo que no cambió no se envía, así no se revalida ni se reescribe. La categoría, el
   * stock y el estado (activo/desactivado) nunca cambian desde el Excel.
   */
  private toUpdateInput(item: PlannedRow, ids: Awaited<ReturnType<ImportsService['ensureCatalogs']>>): ProductUpdateInput {
    const { row } = item;
    const changed = new Set(item.changes.map((c) => c.field));
    return {
      ...(changed.has('brand') && { brandId: ids.brand.get(normalizeKey(row.brand)) as string }),
      ...(changed.has('supplier') && row.supplier && { supplierId: ids.supplier.get(normalizeKey(row.supplier)) as string }),
      ...(changed.has('ref') && { manufacturerRef: toUpper(row.ref) }),
      ...(changed.has('application') && { applicationText: toUpper(row.application) }),
      ...(changed.has('position') && item.positionId && { positionId: item.positionId }),
      ...(changed.has('side') && item.sideId && { sideId: item.sideId }),
      ...(changed.has('barcode') && row.barcode && { barcode: row.barcode }),
      ...(changed.has('locations') && { locationIds: row.locations.map((code) => ids.location.get(normalizeKey(code)) as string) }),
      ...(changed.has('costGross') && { costGross: row.costGross }),
      // Una UTILIDAD % vacía hace que el producto vuelva a seguir la de su categoría o la general.
      ...(changed.has('marginPct') && { marginPct: row.marginPct ?? null }),
      ...(changed.has('stockMin') && row.stockMin !== undefined && { stockMin: row.stockMin }),
      ...(changed.has('targetStock') && row.targetStock !== undefined && { targetStock: row.targetStock }),
      ...(changed.has('fiscalBook') && row.fiscalBook !== undefined && { fiscalBook: row.fiscalBook }),
    };
  }
}
