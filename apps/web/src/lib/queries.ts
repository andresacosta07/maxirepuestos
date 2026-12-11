import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { MANUAL_MOVEMENT_TYPES, ProductLot, RuleChange, StockStatus } from '@maxi/shared';
import { api } from './api';
import { refreshBusinessData } from './refresh';
import type {
  Catalogs,
  ImportPreview,
  ImportResult,
  Movement,
  MovementEntry,
  MovementResult,
  PriceHistoryEntry,
  RuleApplyResult,
  RulePreview,
  RulesResponse,
  OrderDetail,
  OrderSummary,
  Page,
  Product,
  ProductDetail,
  Suggestions,
  PriceChangeRow,
  ProductLabel,
} from './types';

/** "ON_ORDER" = has a purchase order whose goods have not fully arrived. */
export type StatusFilter = '' | StockStatus | 'ON_ORDER';

/** Value of the supplier filter that lists the products that have NO supplier. */
export const WITHOUT_SUPPLIER = 'none';
/** Value of the supplier filter that lists the products that HAVE a supplier (any). */
export const WITH_SUPPLIER = 'any';

export interface ProductFilters {
  q: string;
  categoryId: string;
  brandId: string;
  supplierId: string;
  status: StatusFilter;
  /** Also list products that were deactivated. */
  includeInactive: boolean;
}

export type SortField = 'sku' | 'brand' | 'manufacturerRef' | 'category' | 'supplier' | 'stockOnHand' | 'salePrice';

export interface ProductQuery extends ProductFilters {
  sort: SortField;
  dir: 'asc' | 'desc';
  page: number;
  pageSize: number;
}

/** The filter part of the query string (shared by the list and the Excel export). */
export function filterParams(filters: ProductFilters): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.q.trim()) params.set('q', filters.q.trim());
  if (filters.categoryId) params.set('categoryId', filters.categoryId);
  if (filters.brandId) params.set('brandId', filters.brandId);
  if (filters.supplierId === WITHOUT_SUPPLIER) params.set('hasSupplier', 'false');
  else if (filters.supplierId === WITH_SUPPLIER) params.set('hasSupplier', 'true');
  else if (filters.supplierId) params.set('supplierId', filters.supplierId);
  if (filters.status === 'ON_ORDER') params.set('onOrder', 'true');
  else if (filters.status) params.set('stockStatus', filters.status);
  if (filters.includeInactive) params.set('includeInactive', 'true');
  return params;
}

function listParams(query: ProductQuery): string {
  const params = filterParams(query);
  params.set('sort', query.sort);
  params.set('dir', query.dir);
  params.set('page', String(query.page));
  params.set('pageSize', String(query.pageSize));
  return params.toString();
}

export const useProducts = (query: ProductQuery) =>
  useQuery({
    queryKey: ['products', query],
    queryFn: () => api.get<Page<Product>>(`/products?${listParams(query)}`),
    placeholderData: keepPreviousData,
  });

/** Counts only (page size 1), for the summary cards. */
/** How many products are in a state; `hasSupplier` splits those with a supplier from the ones without (informative). */
export const useProductCount = (status: StatusFilter, hasSupplier?: boolean) =>
  useQuery({
    queryKey: ['products', 'count', status, hasSupplier],
    queryFn: async () => {
      const params = filterParams({ q: '', categoryId: '', brandId: '', supplierId: '', status, includeInactive: false });
      if (hasSupplier !== undefined) params.set('hasSupplier', String(hasSupplier));
      params.set('pageSize', '1');
      return (await api.get<Page<Product>>(`/products?${params.toString()}`)).total;
    },
  });

export const useCatalogs = () =>
  useQuery({
    queryKey: ['catalogs'],
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<Catalogs> => {
      const [categories, brands, suppliers, positions, sides, locations] = await Promise.all([
        api.get<Catalogs['categories']>('/catalogs/categories'),
        api.get<Catalogs['brands']>('/catalogs/brands'),
        api.get<Catalogs['suppliers']>('/catalogs/suppliers'),
        api.get<Catalogs['positions']>('/catalogs/positions'),
        api.get<Catalogs['sides']>('/catalogs/sides'),
        api.get<Catalogs['locations']>('/catalogs/locations'),
      ]);
      return { categories, brands, suppliers, positions, sides, locations };
    },
  });

export const useProductDetail = (id: string | null) =>
  useQuery({
    queryKey: ['product', id],
    queryFn: () => api.get<ProductDetail>(`/products/${id}`),
    enabled: id !== null,
  });

export const useMovements = (productId: string | null) =>
  useQuery({
    queryKey: ['movements', productId],
    queryFn: () => api.get<Page<Movement>>(`/products/${productId}/movements?pageSize=10`),
    enabled: productId !== null,
  });

export interface MovementInput {
  productId: string;
  type: (typeof MANUAL_MOVEMENT_TYPES)[number];
  quantity: number;
  reason: string;
  /** Solo en una entrada: precio bruto por unidad con el que llegó (lotes, 2026-12-11). */
  costGross?: number;
}

export function useRegisterMovement() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: MovementInput) => api.postJson<MovementResult>('/stock-movements', input),
    onSuccess: () => refreshBusinessData(client),
  });
}

/** Partial edit of a product (the API validates every field). `null` clears an optional value. */
export interface ProductPatch {
  /** Otra categoría = SKU nuevo con el consecutivo de esa categoría. */
  categoryId?: string;
  brandId?: string;
  supplierId?: string | null;
  manufacturerRef?: string;
  applicationText?: string;
  positionId?: string | null;
  sideId?: string | null;
  barcode?: string | null;
  locationIds?: string[];
  costGross?: number | null;
  /** The product's OWN margin; null = it follows its category's margin or the general one. */
  marginPct?: number | null;
  stockMin?: number;
  targetStock?: number;
  fiscalBook?: boolean;
  isActive?: boolean;
}

export function useUpdateProduct() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: ProductPatch }) => api.patchJson<Product>(`/products/${id}`, patch),
    onSuccess: () => refreshBusinessData(client),
  });
}

export const usePreviewImport = () => useMutation({ mutationFn: (file: File) => api.postFile<ImportPreview>('/imports/preview', file) });

export function useConfirmImport() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ file, updateStock }: { file: File; updateStock: boolean }) =>
      api.postFile<ImportResult>(`/imports/confirm?updateStock=${updateStock}`, file),
    onSuccess: () => {
      refreshBusinessData(client);
    },
  });
}

// ---------- Parametric lists (categories, brands, suppliers, positions, sides, locations) ----------

export type CatalogKind = 'categories' | 'brands' | 'suppliers' | 'positions' | 'sides' | 'locations';

/** Creates or edits an item of a list (rename, activate/deactivate). Everything that shows names must refresh. */
export function useCatalogAction() {
  const client = useQueryClient();
  const done = () => {
    refreshBusinessData(client);
  };
  return {
    create: useMutation({
      mutationFn: ({ kind, body }: { kind: CatalogKind; body: Record<string, unknown> }) => api.postJson<{ id: string }>(`/catalogs/${kind}`, body),
      onSuccess: done,
    }),
    update: useMutation({
      mutationFn: ({ kind, id, body }: { kind: CatalogKind; id: string; body: Record<string, string | boolean> }) =>
        api.patchJson<{ id: string }>(`/catalogs/${kind}/${id}`, body),
      onSuccess: done,
    }),
  };
}

// ---------- Histories ----------

export interface HistoryFilters {
  q: string;
  /** Movement type or price-change origin ("" = all). */
  kind: string;
  from: string;
  to: string;
  page: number;
}

function historyParams(f: HistoryFilters, kindName: 'type' | 'source', extra: Record<string, string> = {}): string {
  const params = new URLSearchParams({ page: String(f.page), pageSize: '25', ...extra });
  if (f.q.trim()) params.set('q', f.q.trim());
  if (f.kind) params.set(kindName, f.kind);
  if (f.from) params.set('from', f.from);
  if (f.to) params.set('to', f.to);
  return params.toString();
}

export const useGlobalMovements = (filters: HistoryFilters, enabled = true) =>
  useQuery({
    queryKey: ['movements', 'global', filters],
    queryFn: () => api.get<Page<MovementEntry>>(`/stock-movements?${historyParams(filters, 'type')}`),
    placeholderData: keepPreviousData,
    enabled,
  });

export const useGlobalPriceHistory = (filters: HistoryFilters, enabled = true) =>
  useQuery({
    queryKey: ['price-history', 'global', filters],
    queryFn: () => api.get<Page<PriceHistoryEntry>>(`/price-history?${historyParams(filters, 'source')}`),
    placeholderData: keepPreviousData,
    enabled,
  });

/** Los lotes del producto (costo de cada llegada; solo administrador). Cuelga de 'product': se refresca con él. */
export const useProductLots = (productId: string) =>
  useQuery({
    queryKey: ['product', productId, 'lots'],
    queryFn: () => api.get<{ items: ProductLot[] }>(`/products/${productId}/lots`),
  });

export const useProductPriceHistory = (productId: string) =>
  useQuery({
    queryKey: ['price-history', productId],
    queryFn: () => api.get<Page<PriceHistoryEntry>>(`/products/${productId}/price-history?pageSize=20`),
  });

// ---------- Pricing settings ----------

export const useRules = () =>
  useQuery({
    queryKey: ['rules'],
    queryFn: () => api.get<RulesResponse>('/pricing/rules'),
  });

/** How many stored prices differ from what the current configuration gives (e.g. after the formula changed). */
export const useStalePrices = () =>
  useQuery({
    queryKey: ['rules', 'stale'],
    queryFn: () => api.postJson<RulePreview>('/pricing/rules/preview', { type: 'RECALCULATE' }),
  });

export const usePreviewRule = () => useMutation({ mutationFn: (change: RuleChange) => api.postJson<RulePreview>('/pricing/rules/preview', change) });

export function useApplyRule() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (change: RuleChange & { expectedHash: string }) => api.postJson<RuleApplyResult>('/pricing/rules/apply', change),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['rules'] });
      refreshBusinessData(client);
    },
  });
}

// ---------- Products with their own margin ----------

export interface BulkPricingPreview {
  matchedCount: number;
  pricedCount: number;
  priceChangedCount: number;
  skippedCount: number;
  skipped: Array<ProductLabel & { reason: string }>;
  sample: PriceChangeRow[];
  hash: string;
}

/** The filter of "products with their own margin (they ignore the settings)", optionally inside one category. */
const ownPricingFilter = (categoryId: string) => ({ ownPricing: true, ...(categoryId && { categoryId }) });

export const useOwnPricingCount = () =>
  useQuery({
    queryKey: ['products', 'own-pricing'],
    queryFn: async () => (await api.get<Page<Product>>('/products?pageSize=1&ownPricing=true')).total,
  });

export const usePreviewUseSettings = () =>
  useMutation({
    mutationFn: (categoryId: string) =>
      api.postJson<BulkPricingPreview>('/products/bulk-pricing/preview', { filter: ownPricingFilter(categoryId), marginPct: null }),
  });

export function useApplyUseSettings() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ categoryId, expectedHash }: { categoryId: string; expectedHash: string }) =>
      api.postJson<{ batchId: string; updatedCount: number; priceChangedCount: number }>('/products/bulk-pricing/apply', {
        filter: ownPricingFilter(categoryId),
        marginPct: null,
        expectedHash,
      }),
    onSuccess: () => refreshBusinessData(client),
  });
}

// ---------- Minimum stock of many products ----------

export interface StockMinResult {
  /** Products whose minimum changes. */
  count: number;
  /** Of those, how many get their target raised to the new minimum (the target is never below the minimum). */
  targetRaisedCount: number;
}

/** The filters on screen, in the shape the bulk endpoints expect (same rules as the list and the export). */
const bulkFilter = (filters: ProductFilters) => Object.fromEntries(filterParams(filters));

export const usePreviewStockMin = () =>
  useMutation({
    mutationFn: async ({ filters, stockMin }: { filters: ProductFilters; stockMin: number }): Promise<StockMinResult> => {
      const r = await api.postJson<{ matchedCount: number; targetRaisedCount: number }>('/products/bulk-stock-min/preview', {
        filter: bulkFilter(filters),
        stockMin,
      });
      return { count: r.matchedCount, targetRaisedCount: r.targetRaisedCount };
    },
  });

export function useApplyStockMin() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ filters, stockMin }: { filters: ProductFilters; stockMin: number }): Promise<StockMinResult> => {
      const r = await api.postJson<{ updatedCount: number; targetRaisedCount: number }>('/products/bulk-stock-min', {
        filter: bulkFilter(filters),
        stockMin,
      });
      return { count: r.updatedCount, targetRaisedCount: r.targetRaisedCount };
    },
    onSuccess: () => refreshBusinessData(client),
  });
}

// ---------- Purchasing ----------

/** enabled = false while the person has no permission for it (a salesperson must not call it). */
export const useSuggestions = (includeShortfall: boolean, enabled = true) =>
  useQuery({
    enabled,
    queryKey: ['suggestions', includeShortfall],
    queryFn: () => api.get<Suggestions>(`/replenishment/suggestions?includeShortfall=${includeShortfall}`),
  });

/** Pedidos de a 25, paginados (M-21: antes se mostraban máximo 50 y los más viejos desaparecían sin aviso). */
export const useOrders = (openOnly: boolean, page: number) =>
  useQuery({
    queryKey: ['orders', openOnly, page],
    queryFn: () => api.get<Page<OrderSummary>>(`/purchase-orders?pageSize=25&page=${page}${openOnly ? '&open=true' : ''}`),
    placeholderData: keepPreviousData,
  });

export const useOrder = (id: string | null) =>
  useQuery({
    queryKey: ['order', id],
    queryFn: () => api.get<OrderDetail>(`/purchase-orders/${id}`),
    enabled: id !== null,
  });

export function useCreateOrder() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      supplierId: string;
      lines: Array<{ productId: string; quantity: number }>;
      notes?: string;
      /** Pedido de contado: la factura nace con el pedido y, con cuenta, se paga ya. */
      prepayment?: { amount: number; invoiceDate?: string; reference?: string; payFromAccountId?: string };
    }) => api.postJson<OrderDetail>('/purchase-orders', input),
    onSuccess: () => refreshBusinessData(client),
  });
}

export function useReceiveOrder() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      lines,
      extraLines = [],
      freight = 0,
    }: {
      id: string;
      lines: Array<{ lineId: string; quantity: number; closeRest?: boolean; costGross?: number }>;
      extraLines?: Array<{ productId: string; quantity: number; costGross?: number }>;
      /** Flete sin IVA (0 = no cobraron). */
      freight?: number;
    }) => api.postJson<OrderDetail>(`/purchase-orders/${id}/receive`, { lines, extraLines, freight }),
    onSuccess: () => refreshBusinessData(client),
  });
}

export function useCancelOrder() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.postJson<OrderDetail>(`/purchase-orders/${id}/cancel`, {}),
    onSuccess: () => refreshBusinessData(client),
  });
}
