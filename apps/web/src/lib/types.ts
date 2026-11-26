import type { MarginSource, MovementType, OrderStatus, PriceSource, RoundingRule, StockStatus } from '@maxi/shared';

export interface Named {
  id: string;
  name: string;
}

/** A supplier with its contact data (older ones may still lack them). */
export interface Supplier extends Named {
  email: string | null;
  phone: string | null;
  contactName: string | null;
}

export interface OpenOrderRef {
  id: string;
  number: number;
  pending: number;
}

export interface Product {
  id: string;
  sku: string;
  barcode: string | null;
  category: Named & { skuPrefix: string; requiresPosition: boolean; requiresSide: boolean };
  brand: Named;
  supplier: Named | null;
  manufacturerRef: string;
  applicationText: string;
  position: Named | null;
  side: Named | null;
  locations: Array<{ id: string; code: string; isPrimary: boolean }>;
  costGross: number | null;
  costNet: number | null;
  costWithIva: number | null;
  salePrice: number;
  profitAmount: number | null;
  profitPct: number | null;
  /** The product's OWN margin; null = it follows its category's margin or the general one. */
  ownMarginPct: number | null;
  stockOnHand: number;
  stockMin: number;
  targetStock: number;
  stockStatus: StockStatus;
  shortfall: number;
  lowStock: boolean;
  /** Units still to arrive from open purchase orders (0 = no order placed). */
  onOrder: number;
  openOrders: OpenOrderRef[];
  isActive: boolean;
  /** Its sales go to the libro fiscal. */
  fiscalBook: boolean;
  createdAt: string;
  updatedAt: string;
}

/** The values that apply to a product (null `values` = it cannot be priced yet; see `error`). */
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

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface Movement {
  id: string;
  type: MovementType;
  quantity: number;
  signedDelta: number;
  stockBefore: number;
  stockAfter: number;
  reason: string;
  user: string;
  createdAt: string;
}

/** A movement in the global history also says which product it belongs to. */
export interface MovementEntry extends Movement {
  productId: string;
  sku: string | null;
  brand: string | null;
  ref: string | null;
  position: string | null;
  side: string | null;
}

export interface PriceHistoryEntry {
  id: string;
  source: PriceSource;
  batchId: string | null;
  product: { id: string; sku: string; brand: string; ref: string; position: string | null; side: string | null };
  oldValues: Record<string, number | null | undefined>;
  newValues: Record<string, number | null | undefined>;
  user: string;
  createdAt: string;
}

// ---------- Pricing settings ----------

export interface GeneralSettings {
  ivaPct: number;
  roundingRule: RoundingRule;
  marginPct: number;
}

/** The whole configuration: general values, supplier discounts and category margins. */
export interface RulesResponse {
  general: GeneralSettings | null;
  suppliers: Array<{ supplierId: string; name: string; discountPct: number }>;
  categories: Array<{ categoryId: string; name: string; marginPct: number }>;
}

/** What identifies a product in a list of changes (the SKU alone says little). */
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

/** The answer to registering a movement: tells which purchase orders an entry was assigned to. */
export interface MovementResult extends Movement {
  receivedAgainst: Array<{ orderNumber: number; quantity: number; status: OrderStatus }>;
}

/** The parametric lists, each item with how many products use it. */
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

export interface ImportPreview {
  totalRows: number;
  validCount: number;
  createCount: number;
  updateCount: number;
  errorCount: number;
  newBrands: string[];
  newLocations: string[];
  ignoredColumns: string[];
  /** True when the file was the owner's workbook (one sheet per category) read as it is. */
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
  stockAdjustedCount: number;
  errorCount: number;
  errors: ImportIssue[];
  errorsTruncated: boolean;
  /** null = se procesaron todas las filas; si no, la fila donde un problema inesperado la detuvo (las siguientes no se procesaron). */
  stopped: { rowNumber: number; reason: string } | null;
}

// ---------- Purchasing ----------

export interface Suggestion {
  productId: string;
  sku: string;
  brand: string;
  ref: string;
  application: string;
  category: string;
  position: string | null;
  side: string | null;
  stockOnHand: number;
  stockMin: number;
  targetStock: number;
  stockStatus: StockStatus;
  shortfall: number;
  onOrder: number;
  openOrders: OpenOrderRef[];
  suggestedQuantity: number;
  covered: boolean;
  costGross: number | null;
}

export interface SuggestionGroup {
  supplier: Named | null;
  items: Suggestion[];
}

export interface Suggestions {
  groups: SuggestionGroup[];
  totalProducts: number;
}

export interface OrderSummary {
  id: string;
  number: number;
  code: string;
  status: OrderStatus;
  supplier: Named;
  createdAt: string;
  lineCount: number;
  unitsOrdered: number;
  unitsReceived: number;
}

export interface OrderLine {
  id: string;
  productId: string;
  sku: string;
  brand: string;
  ref: string;
  application: string;
  category: string;
  position: string | null;
  side: string | null;
  quantityOrdered: number;
  quantityReceived: number;
  pending: number;
  /** The supplier will not send the rest. */
  isClosed: boolean;
  unitCost: number | null;
  stockOnHand: number;
  stockMin: number;
  targetStock: number;
  stockStatus: StockStatus;
}

export interface OrderDetail {
  id: string;
  number: number;
  code: string;
  status: OrderStatus;
  notes: string | null;
  supplier: Supplier;
  createdBy: string;
  createdAt: string;
  receivedAt: string | null;
  cancelledAt: string | null;
  lines: OrderLine[];
  totals: { units: number; received: number; estimatedCost: number };
}
