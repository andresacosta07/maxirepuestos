import type { MarginSource, Movement, Named, OrderStatus, PriceSource, Product, RoundingRule, Supplier } from '@maxi/shared';

// Las respuestas que arma un serializador de la API tienen su tipo en packages/shared (M-14 de AUDITORIA.md): la API declara
// que devuelve ese tipo y la web lo usa, así un campo renombrado o quitado hace fallar `tsc` en vez de la pantalla.
export type {
  Movement,
  MovementEntry,
  Named,
  OpenOrderRef,
  OrderDetail,
  OrderLine,
  OrderSummary,
  Page,
  Product,
  Suggestion,
  SuggestionGroup,
  Suggestions,
  Supplier,
} from '@maxi/shared';

/** Los valores que aplican a un producto (`values` null = todavía no se le puede calcular precio; ver `error`). */
export interface ResolvedValues {
  discountPct: number;
  ivaPct: number;
  roundingRule: RoundingRule;
  marginPct: number;
  marginSource: MarginSource;
}

export interface ProductDetail extends Product {
  pricingResolved: { values: ResolvedValues | null; error: string | null };
}

export interface PriceHistoryEntry {
  id: string;
  source: PriceSource;
  batchId: string | null;
  product: { id: string; sku: string; brand: string; ref: string; category: string; application: string; position: string | null; side: string | null };
  oldValues: Record<string, number | null | undefined>;
  newValues: Record<string, number | null | undefined>;
  user: string;
  createdAt: string;
}

// ---------- Configuración de precios ----------

export interface GeneralSettings {
  ivaPct: number;
  roundingRule: RoundingRule;
  marginPct: number;
}

/** Toda la configuración: valores generales, descuentos por proveedor y utilidades por categoría. */
export interface RulesResponse {
  general: GeneralSettings | null;
  suppliers: Array<{ supplierId: string; name: string; discountPct: number }>;
  categories: Array<{ categoryId: string; name: string; marginPct: number }>;
}

/** Lo que identifica a un producto en una lista de cambios (el SKU solo dice poco). */
export interface ProductLabel {
  sku: string;
  brand: string;
  ref: string;
  application: string;
  category: string;
  supplier: string | null;
}

export interface PriceChangeRow extends ProductLabel {
  beforePrice: number;
  afterPrice: number;
}

export interface RulePreview {
  affectedCount: number;
  priceChangedCount: number;
  unaffectedCount: number;
  skippedCount: number;
  skipped: Array<ProductLabel & { reason: string }>;
  sample: PriceChangeRow[];
  hash: string;
}

export interface RuleApplyResult {
  batchId: string;
  productsRecalculated: number;
  pricesChanged: number;
  skippedCount: number;
}

/** La respuesta al registrar un movimiento: dice a qué pedidos se asignó una entrada. */
export interface MovementResult extends Movement {
  receivedAgainst: Array<{ orderNumber: number; quantity: number; status: OrderStatus }>;
}

/** Las listas paramétricas, cada elemento con cuántos productos lo usan. */
export interface Catalogs {
  categories: Array<Named & { skuPrefix: string; requiresPosition: boolean; requiresSide: boolean; isActive: boolean; productCount: number }>;
  brands: Array<Named & { isActive: boolean; productCount: number }>;
  suppliers: Array<Supplier & { isActive: boolean; productCount: number }>;
  positions: Array<Named & { isActive: boolean; productCount: number }>;
  sides: Array<Named & { isActive: boolean; productCount: number }>;
  locations: Array<{ id: string; code: string; description: string | null; isActive: boolean; productCount: number }>;
}

export interface ImportIssue {
  row: number;
  messages: string[];
}

/** Un producto existente que cambia con el Excel: campo por campo (2026-12-12). */
export interface ImportChange {
  row: number;
  sku: string;
  name: string;
  detail: string;
  changes: Array<{ label: string; before: string; after: string }>;
  /** Solo si cambia algo que mueve el precio (precio bruto, utilidad, proveedor). */
  salePrice: { before: number; after: number } | null;
  /** Unidades en stock cuyo costo se corrige (cambió el precio bruto). */
  unitsRevalued: number;
}

export interface ImportPreview {
  totalRows: number;
  /** Filas que se guardarán (nuevas + con cambios). */
  validCount: number;
  createCount: number;
  updateCount: number;
  /** Productos existentes iguales a su fila: no se tocan. */
  unchangedCount: number;
  /** Productos existentes con CANTIDAD distinta de su stock. */
  stockDiffCount: number;
  changes: ImportChange[];
  changesTruncated: boolean;
  errorCount: number;
  newBrands: string[];
  newLocations: string[];
  ignoredColumns: string[];
  /** true cuando el archivo era el libro del dueño (una hoja por categoría) leído tal cual. */
  legacy: boolean;
  sheets: string[];
  skippedBlankRows: number;
  errors: ImportIssue[];
  errorsTruncated: boolean;
}

export interface ImportResult {
  totalRows: number;
  createdCount: number;
  updatedCount: number;
  unchangedCount: number;
  stockAdjustedCount: number;
  errorCount: number;
  errors: ImportIssue[];
  errorsTruncated: boolean;
  /** null = se procesaron todas las filas; si no, la fila donde un problema inesperado la detuvo (las siguientes no se procesaron). */
  stopped: { rowNumber: number; reason: string } | null;
}
