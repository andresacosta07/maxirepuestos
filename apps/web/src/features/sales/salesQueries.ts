import { keepPreviousData, useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AccountKind, CostBreakdown, RegisterStatus, SaleDetail, SaleProfitResponse, SalesCollected, SaleStatus, SaleSummary } from '@maxi/shared';
import { api } from '../../lib/api';
import { refreshBusinessData } from '../../lib/refresh';
import type { Page } from '../../lib/types';
import type { DraftLine } from './saleDraft';

export type { SaleDetail, SaleSummary } from '@maxi/shared';

export interface SaleOptions {
  mechanics: Array<{ id: string; name: string; isDefault: boolean }>;
  accounts: Array<{ id: string; name: string; kind: AccountKind }>;
  mechanicShare: number;
}

/** La venta recién guardada, como la devuelve la API (nunca con costos): es la misma venta completa del detalle. */
export type SaleResult = SaleDetail;

export interface PriceCheck {
  listPrice: number;
  profitAmount: number;
  profitPct: number | null;
  allowed: boolean;
  /** Solo para el administrador: cómo se llegó al costo (bruto, descuento, neto, IVA). */
  costBreakdown?: CostBreakdown;
}

/**
 * Si la caja de hoy está cerrada (no se vende, no se abona, no se anula). Se refresca con cualquier acción del negocio y cada
 * minuto, porque el administrador puede cerrar o reabrir el día desde otro equipo.
 */
export const useSalesRegister = () =>
  useQuery({ queryKey: ['sales-register'], refetchInterval: 60_000, queryFn: () => api.get<RegisterStatus>('/sales/register') });

export const useSaleOptions = () => useQuery({ queryKey: ['sale-options'], staleTime: 60_000, queryFn: () => api.get<SaleOptions>('/sales/options') });

export function useCreateSale() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: Record<string, unknown>) => api.postJson<SaleResult>('/sales', body),
    // Vender cambia el stock, las ventas, la caja y el libro fiscal: se refresca todo lo del negocio.
    onSuccess: () => refreshBusinessData(client),
  });
}

/**
 * Utilidad de las líneas PRODUCT a las que se les cambió el precio (se pregunta al servidor, que conoce el costo).
 * El vendedor ve la utilidad mientras edita un precio; las líneas que siguen con su precio de lista no se preguntan
 * (`includeUnedited` las pregunta todas: Mercado Libre y el administrador, que ve el desglose del costo de cada repuesto).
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

// ---------- Configuración (administrador) ----------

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

/** Crear / editar mecánicos y cuentas. Las listas de configuración y las opciones de venta se refrescan después de cada cambio. */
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

// ---------- Historial, abonos y anulación ----------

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

/** Lo cobrado por cuenta en un período (null = no pedir nada: fechas al revés). La misma regla del cierre de caja. */
export const useSalesCollected = (range: { from: string; to: string } | null) =>
  useQuery({
    queryKey: ['sales-collected', range],
    queryFn: () => api.get<SalesCollected>(`/sales/collected?from=${range?.from}&to=${range?.to}`),
    enabled: range !== null,
    placeholderData: keepPreviousData,
  });

export const useSale = (id: string) => useQuery({ queryKey: ['sale', id], queryFn: () => api.get<SaleDetail>(`/sales/${id}`) });

/** Un abono o una anulación cambian la venta, el historial, la caja y (al anular) el stock. */
function useRefreshSales() {
  const client = useQueryClient();
  return () => refreshBusinessData(client);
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

/** La utilidad real de la venta: solo administradores (usa el costo guardado en cada línea). */
export const useSaleProfit = (id: string, enabled: boolean) =>
  useQuery({ queryKey: ['sale-profit', id], queryFn: () => api.get<SaleProfitResponse>(`/sales/${id}/profit`), enabled });
