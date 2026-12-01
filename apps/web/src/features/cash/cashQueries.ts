import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CashOverview, CloseRow, DayView, MonthRow, MonthView, TransferList } from '@maxi/shared';
import { api } from '../../lib/api';
import { refreshBusinessData } from '../../lib/refresh';

// Las respuestas de la caja tienen su tipo en packages/shared (M-14 de AUDITORIA.md).
export type {
  CashAccount,
  CashOverview,
  CloseRow,
  ConfiguredOverview,
  DayAccount,
  DayEntry,
  DayView,
  MonthFiguresView,
  MonthRow,
  MonthView,
  UnconfiguredOverview,
} from '@maxi/shared';

export interface MonthCloseBody {
  sellerPay?: { accountId: string; amount: number };
  mechanicBonus?: { accountId: string; amount: number };
  owner: Array<{ accountId: string; amount: number }>;
}

/**
 * La caja se cuadra mientras el vendedor puede seguir vendiendo en otro equipo: sus pantallas se actualizan solas cada 30 s y al
 * volver a la ventana, para no cuadrar contra números viejos (M-7 de AUDITORIA.md). El servidor igual recalcula al cerrar.
 */
const LIVE = { refetchInterval: 30_000, refetchOnWindowFocus: true } as const;

export const useCashOverview = () => useQuery({ queryKey: ['cash', 'overview'], queryFn: () => api.get<CashOverview>('/cash'), ...LIVE });
export const useCashDay = (day: string | null) =>
  useQuery({ queryKey: ['cash', 'day', day], queryFn: () => api.get<DayView>(`/cash/days/${day}`), enabled: day !== null, ...LIVE });
export const useCashMonth = (month: string) =>
  useQuery({ queryKey: ['cash', 'month', month], queryFn: () => api.get<MonthView>(`/cash/months/${month}`), ...LIVE });
export const useCashMonths = () => useQuery({ queryKey: ['cash', 'months'], queryFn: () => api.get<MonthRow[]>('/cash/months') });
/** El registro de traslados de un período (está bajo 'cash': cada cambio de la caja lo refresca). */
export const useCashTransfers = (from: string, to: string, enabled: boolean) =>
  useQuery({
    queryKey: ['cash', 'transfers', from, to],
    queryFn: () => api.get<TransferList>(`/cash/transfers?${new URLSearchParams({ from, to }).toString()}`),
    enabled,
  });
export const useCashCloses = () => useQuery({ queryKey: ['cash', 'closes'], queryFn: () => api.get<CloseRow[]>('/cash/closes') });

export interface CloseBody {
  counted: Array<{ accountId: string; amount: number }>;
  lunchSeller: boolean;
  lunchMechanic: boolean;
  refunds: Array<{ saleId: string; accountId: string }>;
}

/** Vuelve a pedir ya los números de la caja (antes de confirmar un cierre: que no se cuadre contra datos viejos). */
export function useRefreshCash() {
  const client = useQueryClient();
  return () => void client.invalidateQueries({ queryKey: ['cash'] });
}

/** Cada cambio refresca la caja y lo que depende de ella (capacidad de pago en Cuentas por pagar, ventas devueltas…). */
export function useCashActions() {
  const client = useQueryClient();
  const done = () => refreshBusinessData(client);
  return {
    setup: useMutation({
      mutationFn: (body: { openingDate: string; lunchAmount: number; balances: Array<{ accountId: string; amount: number }> }) =>
        api.postJson('/cash/setup', body),
      onSuccess: done,
    }),
    updateLunch: useMutation({ mutationFn: (lunchAmount: number) => api.patchJson('/cash/settings', { lunchAmount }), onSuccess: done }),
    updateInvestment: useMutation({ mutationFn: (investmentKeep: number) => api.patchJson('/cash/settings', { investmentKeep }), onSuccess: done }),
    closeMonth: useMutation({
      mutationFn: ({ month, body }: { month: string; body: MonthCloseBody }) => api.postJson<MonthView>(`/cash/months/${month}/close`, body),
      onSuccess: done,
    }),
    reopenMonth: useMutation({
      mutationFn: ({ month, reason }: { month: string; reason: string }) => api.postJson<MonthView>(`/cash/months/${month}/reopen`, { reason }),
      onSuccess: done,
    }),
    createEntry: useMutation({ mutationFn: (body: Record<string, unknown>) => api.postJson<DayView>('/cash/entries', body), onSuccess: done }),
    createTransfer: useMutation({ mutationFn: (body: Record<string, unknown>) => api.postJson<DayView>('/cash/transfers', body), onSuccess: done }),
    voidEntry: useMutation({
      mutationFn: ({ id, reason }: { id: string; reason: string }) => api.postJson<DayView>(`/cash/entries/${id}/void`, { reason }),
      onSuccess: done,
    }),
    closeDay: useMutation({
      mutationFn: ({ day, body }: { day: string; body: CloseBody }) => api.postJson<DayView>(`/cash/days/${day}/close`, body),
      onSuccess: done,
    }),
    reopenDay: useMutation({
      mutationFn: ({ day, reason }: { day: string; reason: string }) => api.postJson<DayView>(`/cash/days/${day}/reopen`, { reason }),
      onSuccess: done,
    }),
  };
}
