import { keepPreviousData, useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AccountKind, SaleChannel, SaleLineType, SaleStatus } from '@maxi/shared';
import { api } from '../../lib/api';
import type { Page } from '../../lib/types';
import type { DraftLine } from './saleDraft';

export interface SaleOptions {
  mechanics: Array<{ id: string; name: string; isDefault: boolean }>;
  accounts: Array<{ id: string; name: string; kind: AccountKind }>;
  mechanicShare: number;
}

/** A saved sale as the API returns it (never with costs). */
export interface SaleResult {
  id: string;
  code: string;
  createdAt: string;
  status: SaleStatus;
  total: number;
  paidTotal: number;
  channel: SaleChannel;
  /** What the marketplace kept (0 in the shop). */
  commission: number;
  balance: number;
  laborTotal: number;
  mechanicTotal: number;
  shopLaborTotal: number;
  mechanic: { id: string; name: string } | null;
  customerName: string | null;
  customerPhone: string | null;
  vehiclePlate: string | null;
  vehicleModel: string | null;
}

export interface PriceCheck {
  listPrice: number;
  profitAmount: number;
  profitPct: number | null;
  allowed: boolean;
}

export const useSaleOptions = () => useQuery({ queryKey: ['sale-options'], staleTime: 60_000, queryFn: () => api.get<SaleOptions>('/sales/options') });

export function useCreateSale() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: Record<string, unknown>) => api.postJson<SaleResult>('/sales', body),
    // Selling takes stock: every list that shows it must refresh.
    onSuccess: () => {
      for (const key of ['seller-products', 'seller-product', 'products', 'product', 'movements']) void client.invalidateQueries({ queryKey: [key] });
    },
  });
}

/**
 * Profit of the PRODUCT lines whose price was changed (asked to the server, which knows the cost).
 * The salesperson sees the profit while editing a price; the lines still at their list price are not asked.
 */
export function usePriceChecks(lines: readonly DraftLine[], includeUnedited = false): Map<string, PriceCheck | undefined> {
  const edited = lines.filter((l) => l.type === 'PRODUCT' && l.productId && l.listPrice !== undefined && (includeUnedited || l.unitPrice !== l.listPrice));
  const results = useQueries({
    queries: edited.map((l) => ({
      queryKey: ['price-check', l.productId, l.unitPrice],
      queryFn: () => api.postJson<PriceCheck>('/sales/price-check', { productId: l.productId, unitPrice: l.unitPrice }),
      staleTime: 30_000,
      placeholderData: keepPreviousData,
      retry: false,
    })),
  });
  return new Map(edited.map((l, i) => [l.key, results[i]?.data]));
}

// ---------- Settings (administrator) ----------

export interface MechanicRow {
  id: string;
  name: string;
  isActive: boolean;
  isDefault: boolean;
  salesCount: number;
}

export interface AccountRow {
  id: string;
  name: string;
  kind: AccountKind;
  isActive: boolean;
  paymentsCount: number;
}

export const useMechanics = () => useQuery({ queryKey: ['sales-config', 'mechanics'], queryFn: () => api.get<MechanicRow[]>('/sales-config/mechanics') });
export const useAccounts = () => useQuery({ queryKey: ['sales-config', 'accounts'], queryFn: () => api.get<AccountRow[]>('/sales-config/accounts') });

/** Create / edit mechanics and accounts. The settings lists and the sale options refresh after each one. */
export function useSalesConfigActions() {
  const client = useQueryClient();
  const done = () => {
    void client.invalidateQueries({ queryKey: ['sales-config'] });
    void client.invalidateQueries({ queryKey: ['sale-options'] });
  };
  return {
    createMechanic: useMutation({ mutationFn: (body: { name: string }) => api.postJson('/sales-config/mechanics', body), onSuccess: done }),
    updateMechanic: useMutation({
      mutationFn: ({ id, body }: { id: string; body: { name?: string; isActive?: boolean; isDefault?: boolean } }) =>
        api.patchJson(`/sales-config/mechanics/${id}`, body),
      onSuccess: done,
    }),
    createAccount: useMutation({ mutationFn: (body: { name: string }) => api.postJson('/sales-config/accounts', body), onSuccess: done }),
    updateAccount: useMutation({
      mutationFn: ({ id, body }: { id: string; body: { name?: string; isActive?: boolean } }) => api.patchJson(`/sales-config/accounts/${id}`, body),
      onSuccess: done,
    }),
  };
}

// ---------- History, payments on credit and voiding ----------

export interface SaleSummary {
  id: string;
  code: string;
  createdAt: string;
  status: SaleStatus;
  seller: string;
  customerName: string | null;
  customerPhone: string | null;
  vehiclePlate: string | null;
  vehicleModel: string | null;
  total: number;
  laborTotal: number;
  mechanicTotal: number;
  paidTotal: number;
  channel: SaleChannel;
  /** What the marketplace kept (0 in the shop). */
  commission: number;
  balance: number;
}

export interface SaleDetail extends SaleSummary {
  seller: string;
  mechanic: { id: string; name: string } | null;
  notes: string | null;
  shopLaborTotal: number;
  voidedAt: string | null;
  voidReason: string | null;
  lines: Array<{ id: string; type: SaleLineType; description: string; quantity: number; unitPrice: number; lineTotal: number; mechanicShare: number }>;
  payments: Array<{ id: string; amount: number; createdAt: string; account: { id: string; name: string }; user: string }>;
}

export interface SaleFilters {
  q: string;
  from: string;
  to: string;
  status: '' | SaleStatus;
  page: number;
}

function saleParams(filters: SaleFilters): string {
  const params = new URLSearchParams({ page: String(filters.page), pageSize: '25' });
  if (filters.q.trim()) params.set('q', filters.q.trim());
  if (filters.from) params.set('from', filters.from);
  if (filters.to) params.set('to', filters.to);
  if (filters.status) params.set('status', filters.status);
  return params.toString();
}

export const useSales = (filters: SaleFilters) =>
  useQuery({ queryKey: ['sales', filters], queryFn: () => api.get<Page<SaleSummary>>(`/sales?${saleParams(filters)}`), placeholderData: keepPreviousData });

export const useSale = (id: string) => useQuery({ queryKey: ['sale', id], queryFn: () => api.get<SaleDetail>(`/sales/${id}`) });

/** A payment or a void changes the sale, the history and (when voiding) the stock. */
function useRefreshSales() {
  const client = useQueryClient();
  return () => {
    for (const key of ['sales', 'sale', 'seller-products', 'seller-product', 'products', 'product', 'movements'])
      void client.invalidateQueries({ queryKey: [key] });
  };
}

export function useAddSalePayment() {
  const refresh = useRefreshSales();
  return useMutation({
    mutationFn: ({ id, accountId, amount }: { id: string; accountId: string; amount: number }) =>
      api.postJson<SaleDetail>(`/sales/${id}/payments`, { accountId, amount }),
    onSuccess: refresh,
  });
}

export function useVoidSale() {
  const refresh = useRefreshSales();
  return useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) => api.postJson<SaleDetail>(`/sales/${id}/void`, { reason }),
    onSuccess: refresh,
  });
}

export interface SaleProfit {
  status: SaleStatus;
  channel: SaleChannel;
  productsProfit: number;
  usedParts: number;
  laborShop: number;
  commission: number;
  gross: number;
  /** What the sale really left: the profit minus what the marketplace kept. */
  real: number;
}

/** The sale's real profit: administrators only (it uses the cost saved on each line). */
export const useSaleProfit = (id: string, enabled: boolean) =>
  useQuery({ queryKey: ['sale-profit', id], queryFn: () => api.get<SaleProfit>(`/sales/${id}/profit`), enabled });
