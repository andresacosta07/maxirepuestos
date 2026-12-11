import { z } from 'zod';
import { marginPctSchema } from '../pricing/schemas';
import { MANUAL_MOVEMENT_TYPES, MOVEMENT_TYPES } from './kardex';
import { STOCK_STATUSES } from './stock-status';

const id = z.string().trim().min(1).max(64);
const name = z.string().trim().min(1, 'El nombre es obligatorio').max(80, 'Máximo 80 caracteres');
const pesos = z.number().int('Debe ser un número entero').min(0, 'No puede ser negativo').max(2_000_000_000);
const optionalText = (max: number) => z.string().trim().min(1).max(max);
/** Text kept in capitals so every product and list item looks the same (references, applications, names). */
export const toUpper = (value: string): string => value.toLocaleUpperCase('es-CO');
const upperText = (max: number) => optionalText(max).transform(toUpper);
const upperName = name.transform(toUpper);

// ---------- Catalogs ----------

export const CATALOG_KINDS = ['categories', 'brands', 'suppliers', 'positions', 'sides', 'locations'] as const;
export type CatalogKind = (typeof CATALOG_KINDS)[number];
export const catalogParamsSchema = z.object({ kind: z.enum(CATALOG_KINDS) }).strict();

export const categoryCreateSchema = z
  .object({
    name: upperName,
    skuPrefix: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{2,5}$/, 'Usa de 2 a 5 letras (ej. AMO)'),
    requiresPosition: z.boolean().optional(),
    requiresSide: z.boolean().optional(),
  })
  .strict();
export const nameCreateSchema = z.object({ name: upperName }).strict();
export const locationCreateSchema = z.object({ code: z.string().trim().min(1).max(30).transform(toUpper), description: optionalText(120).optional() }).strict();

/** The contact data every supplier must have (to send orders by e-mail / WhatsApp). */
export const supplierEmail = z.string().trim().toLowerCase().max(120).email('Escribe un correo electrónico válido (ej. ventas@proveedor.com)');
export const supplierPhone = z
  .string()
  .trim()
  .min(1, 'Escribe el teléfono')
  .regex(/^[0-9+()\-\s]+$/, 'El teléfono solo puede tener números, espacios, + - ( )')
  .refine((v) => v.replace(/\D/g, '').length >= 7 && v.replace(/\D/g, '').length <= 15, 'El teléfono debe tener entre 7 y 15 dígitos');
export const supplierContact = z.string().trim().min(2, 'Escribe el nombre del representante').max(80);

export const supplierCreateSchema = z
  .object({
    name: upperName,
    email: supplierEmail,
    phone: supplierPhone,
    contactName: supplierContact,
    /** Proveedor de contado (no da crédito): sus pedidos se pagan al hacerlos (2026-12-09). */
    prepaid: z.boolean().default(false),
  })
  .strict();

/** Every field is optional (a patch); the service rejects the ones that do not apply to the list. */
export const catalogUpdateSchema = z
  .object({
    name: name.optional(),
    isActive: z.boolean().optional(),
    email: supplierEmail.optional(),
    phone: supplierPhone.optional(),
    contactName: supplierContact.optional(),
    prepaid: z.boolean().optional(),
    requiresPosition: z.boolean().optional(),
    requiresSide: z.boolean().optional(),
  })
  .strict()
  .refine((v) => Object.values(v).some((x) => x !== undefined), 'Indica al menos un valor para cambiar');

// ---------- Products ----------

const productFields = {
  brandId: id,
  supplierId: id.nullable(),
  manufacturerRef: upperText(60),
  applicationText: upperText(200),
  /** From the Posiciones list (null = none). */
  positionId: id.nullable(),
  /** From the Lados list (null = none). */
  sideId: id.nullable(),
  barcode: optionalText(64).nullable(),
  locationIds: z.array(id).max(10),
  costGross: pesos.nullable(),
  /** The product's OWN margin ("utilidad"). null = it follows its category / the general margin. */
  marginPct: marginPctSchema.nullable(),
  stockMin: z.number().int().min(0).max(1_000_000),
  /** Stock the shop wants to keep; restock orders suggest what is missing to reach it. */
  targetStock: z.number().int().min(0).max(1_000_000),
  /** Its sales go to the libro fiscal. */
  fiscalBook: z.boolean(),
};

export const productCreateSchema = z
  .object({
    categoryId: id,
    brandId: productFields.brandId,
    supplierId: productFields.supplierId.optional(),
    manufacturerRef: productFields.manufacturerRef,
    applicationText: productFields.applicationText,
    positionId: productFields.positionId.optional(),
    sideId: productFields.sideId.optional(),
    barcode: productFields.barcode.optional(),
    locationIds: productFields.locationIds.optional(),
    costGross: productFields.costGross.optional(),
    marginPct: productFields.marginPct.optional(),
    stockMin: productFields.stockMin.optional(),
    targetStock: productFields.targetStock.optional(),
    fiscalBook: productFields.fiscalBook.optional(),
    initialStock: z.number().int().min(0).max(1_000_000).optional(),
  })
  .strict();
export type ProductCreateInput = z.infer<typeof productCreateSchema>;

export const productUpdateSchema = z
  .object({
    /** Cambiar la categoría le da al producto un SKU NUEVO con el consecutivo de esa categoría; el anterior deja de usarse. */
    categoryId: id.optional(),
    brandId: productFields.brandId.optional(),
    supplierId: productFields.supplierId.optional(),
    manufacturerRef: productFields.manufacturerRef.optional(),
    applicationText: productFields.applicationText.optional(),
    positionId: productFields.positionId.optional(),
    sideId: productFields.sideId.optional(),
    barcode: productFields.barcode.optional(),
    locationIds: productFields.locationIds.optional(),
    costGross: productFields.costGross.optional(),
    marginPct: productFields.marginPct.optional(),
    stockMin: productFields.stockMin.optional(),
    targetStock: productFields.targetStock.optional(),
    fiscalBook: productFields.fiscalBook.optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine((v) => Object.values(v).some((value) => value !== undefined), 'Indica al menos un valor para cambiar');
export type ProductUpdateInput = z.infer<typeof productUpdateSchema>;

// ---------- Listing / filters (query strings are coerced) ----------

const flag = z.union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')]);
const whole = z.coerce.number().int().min(0).max(2_000_000_000);

export const productFilterSchema = z
  .object({
    q: z.string().trim().max(100).optional(),
    categoryId: id.optional(),
    brandId: id.optional(),
    supplierId: id.optional(),
    /** false = only products WITHOUT a supplier (informative: they rarely rotate); true = only those with one. */
    hasSupplier: flag.optional(),
    minPrice: whole.optional(),
    maxPrice: whole.optional(),
    minStock: whole.optional(),
    maxStock: whole.optional(),
    lowStock: flag.optional(),
    stockStatus: z.enum(STOCK_STATUSES).optional(),
    /** true = has a purchase order whose goods have not fully arrived. */
    onOrder: flag.optional(),
    /** true = the product has its own margin (does not follow its category / the general margin). */
    ownPricing: flag.optional(),
    includeInactive: flag.optional(),
  })
  .strict();
export type ProductFilter = z.infer<typeof productFilterSchema>;

export const PRODUCT_SORT_FIELDS = ['sku', 'salePrice', 'stockOnHand', 'updatedAt', 'manufacturerRef', 'category', 'brand', 'supplier'] as const;

export const productListQuerySchema = productFilterSchema
  .extend({
    sort: z.enum(PRODUCT_SORT_FIELDS).default('sku'),
    dir: z.enum(['asc', 'desc']).default('asc'),
    page: z.coerce.number().int().min(1).max(100_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(200).default(50),
  })
  .strict();
export type ProductListQuery = z.infer<typeof productListQuerySchema>;

export const exportQuerySchema = productFilterSchema;

/**
 * Consulta de productos para el VENDEDOR (solo lectura, dentro de Ventas). No admite filtrar ni ordenar por
 * proveedor, costo ni utilidad: así esos datos no se pueden deducir con la consulta.
 */
export const SELLER_SORT_FIELDS = ['sku', 'salePrice', 'stockOnHand', 'manufacturerRef', 'category', 'brand'] as const;

export const sellerProductQuerySchema = z
  .object({
    q: z.string().trim().max(100).optional(),
    categoryId: id.optional(),
    brandId: id.optional(),
    positionId: id.optional(),
    sideId: id.optional(),
    /** true = solo los que tienen unidades. */
    inStock: flag.optional(),
    /** Para avisar al administrador: agotados, con stock bajo o con pedido en camino. */
    status: z.enum(['SOLD_OUT', 'LOW', 'ON_ORDER']).optional(),
    sort: z.enum(SELLER_SORT_FIELDS).default('sku'),
    dir: z.enum(['asc', 'desc']).default('asc'),
    page: z.coerce.number().int().min(1).max(100_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(200).default(25),
  })
  .strict();
export type SellerProductQuery = z.infer<typeof sellerProductQuerySchema>;

export const paginationQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(100_000).default(1),
    pageSize: z.coerce.number().int().min(1).max(200).default(50),
  })
  .strict();
export type PaginationQuery = z.infer<typeof paginationQuerySchema>;

// ---------- Kardex ----------

export const stockMovementCreateSchema = z
  .object({
    productId: id,
    type: z.enum(MANUAL_MOVEMENT_TYPES),
    quantity: z.number().int('La cantidad debe ser entera').min(1, 'La cantidad debe ser mayor a 0').max(1_000_000),
    reason: z.string().trim().min(1, 'El motivo es obligatorio').max(200),
    /** Solo en una ENTRADA (IN): precio bruto por unidad de lo que llegó (vacío = el precio bruto actual del producto). */
    costGross: z.number().int('Usa pesos enteros, sin decimales').min(1, 'Escribe el precio bruto').max(1_000_000_000).optional(),
  })
  .strict()
  .refine((v) => v.costGross === undefined || v.type === 'IN', { path: ['costGross'], message: 'El precio bruto solo aplica a una entrada de mercancía' });
export type StockMovementCreateInput = z.infer<typeof stockMovementCreateSchema>;

/** A calendar day in the shop's time zone (America/Bogota), e.g. 2026-11-23. */
const calendarDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida (AAAA-MM-DD)');

/** Filters of the movement history (global or of one product). */
export const movementListQuerySchema = paginationQuerySchema
  .extend({
    productId: id.optional(),
    type: z.enum(MOVEMENT_TYPES).optional(),
    q: z.string().trim().max(100).optional(),
    from: calendarDay.optional(),
    to: calendarDay.optional(),
  })
  .strict();
export type MovementListQuery = z.infer<typeof movementListQuerySchema>;

/** Where a price change came from. */
export const PRICE_SOURCES = ['INITIAL', 'DIRECT_EDIT', 'RULE_CHANGE', 'BULK_EDIT', 'IMPORT', 'RECEIPT', 'LOT_CHANGE'] as const;
export type PriceSource = (typeof PRICE_SOURCES)[number];

export const PRICE_SOURCE_LABELS: Record<PriceSource, string> = {
  INITIAL: 'Precio inicial',
  DIRECT_EDIT: 'Edición del producto',
  RULE_CHANGE: 'Cambio de configuración',
  BULK_EDIT: 'Edición masiva',
  IMPORT: 'Importación',
  // Lotes (2026-12-11): llegó mercancía más cara, o se acabó el lote que fijaba el precio.
  RECEIPT: 'Llegó mercancía con otro costo',
  LOT_CHANGE: 'Se acabó el lote anterior',
};

export const priceHistoryListQuerySchema = paginationQuerySchema
  .extend({
    productId: id.optional(),
    source: z.enum(PRICE_SOURCES).optional(),
    q: z.string().trim().max(100).optional(),
    from: calendarDay.optional(),
    to: calendarDay.optional(),
  })
  .strict();
export type PriceHistoryListQuery = z.infer<typeof priceHistoryListQuerySchema>;

// ---------- Bulk edits ----------

/** A bulk edit must target something: ids or at least one narrowing filter (never "everything" by accident). */
const bulkFilterSchema = productFilterSchema
  .extend({ ids: z.array(id).min(1).max(2000).optional() })
  .strict()
  .refine(
    (f) =>
      f.ids !== undefined ||
      f.q ||
      f.categoryId ||
      f.brandId ||
      f.supplierId ||
      f.hasSupplier !== undefined ||
      f.lowStock !== undefined ||
      f.stockStatus !== undefined ||
      f.onOrder !== undefined ||
      f.ownPricing !== undefined,
    'Indica productos o al menos un filtro (categoría, marca, proveedor, búsqueda…)',
  );
export type BulkFilter = z.infer<typeof bulkFilterSchema>;

export const bulkStockMinSchema = z.object({ filter: bulkFilterSchema, stockMin: z.number().int().min(0).max(1_000_000) }).strict();
export type BulkStockMinInput = z.infer<typeof bulkStockMinSchema>;

/** Sets the OWN margin of many products at once (null = they follow their category / the general margin again). */
export const bulkPricingPreviewSchema = z.object({ filter: bulkFilterSchema, marginPct: marginPctSchema.nullable() }).strict();
export type BulkPricingInput = z.infer<typeof bulkPricingPreviewSchema>;

export const bulkPricingApplySchema = z
  .object({ filter: bulkFilterSchema, marginPct: marginPctSchema.nullable(), expectedHash: z.string().length(64) })
  .strict();
export type BulkPricingApplyInput = z.infer<typeof bulkPricingApplySchema>;

export const productIdParamSchema = z.object({ id }).strict();
