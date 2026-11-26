import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AccountKind, CashDayStatus, CashEntryType } from '@maxi/shared';
import { api } from '../../lib/api';
import { refreshBusinessData } from '../../lib/refresh';

export interface CashAccount {
  id: string;
  name: string;
  kind: AccountKind;
  isActive: boolean;
}

export interface UnconfiguredOverview {
  configured: false;
  lunchAmount: number;
  investmentKeep: number;
  accounts: CashAccount[];
}

export interface ConfiguredOverview {
  configured: true;
  openingDate: string;
  lunchAmount: number;
  /** What stays in the business when a month is closed. */
  investmentKeep: number;
  accounts: Array<CashAccount & { balance: number; discrepancy: number }>;
  totalAsset: number;
  /** Negative = money missing; positive = extra. The sum of every day's difference. */
  discrepancyTotal: number;
  lastClosedDay: string | null;
  nextDay: string;
  pendingDays: number;
  today: string;
  recentDiscrepancies: Array<{ id: string; day: string; accountName: string; amount: number; note: string | null; source: 'MANUAL' | 'CLOSE' }>;
}

export type CashOverview = UnconfiguredOverview | ConfiguredOverview;

export interface DayAccount extends CashAccount {
  openingBalance: number;
  salesIn: number;
  manualIn: number;
  manualOut: number;
  /** Saved figures of a closed day. */
  snapshot: { otherIn: number; out: number; expected: number; counted: number; difference: number } | null;
}

export interface DayEntry {
  id: string;
  type: CashEntryType;
  accountId: string;
  accountName: string;
  amount: number;
  note: string | null;
  groupId: string | null;
  source: 'MANUAL' | 'CLOSE';
  createdBy: string;
  createdAt: string;
}

export interface DayView {
  day: string;
  status: CashDayStatus;
  isSaturday: boolean;
  lunchAmount: number;
  canClose: boolean;
  blockedReason: string | null;
  canReopen: boolean;
  /** Why this closed day cannot be reopened now: its month is closed. */
  reopenBlockedByMonth: string | null;
  accounts: DayAccount[];
  entries: DayEntry[];
  sales: { count: number; total: number; labor: number; mechanic: number; creditCount: number; creditPending: number };
  mechanics: Array<{ mechanicId: string; name: string; amount: number; salesCount: number }>;
  refunds: Array<{ saleId: string; code: string; customerName: string | null; amount: number }>;
  receivable: { count: number; balance: number };
  closed: { closedAt: string | null; closedBy: string | null; totalAsset: number; discrepancy: number } | null;
}

export interface MonthFiguresView {
  productsProfit: number;
  usedParts: number;
  laborShop: number;
  commissions: number;
  expensesMisc: number;
  expensesLunch: number;
  expensesFees: number;
  expensesBills: number;
  expenses: number;
  discrepancy: number;
}

export interface MonthView {
  month: string;
  status: 'OPEN' | 'CLOSED';
  canClose: boolean;
  blockedReason: string | null;
  payoutDay: string;
  canReopen: boolean;
  bonusMonth: boolean;
  investmentKeep: number;
  figures: MonthFiguresView;
  utility: number;
  kept: number;
  distributable: number;
  closed: {
    day: string;
    utility: number;
    investmentKept: number;
    sellerPay: number;
    mechanicBonus: number;
    ownerPay: number;
    closedAt: string | null;
    reopenCount: number;
  } | null;
}

export interface MonthRow {
  month: string;
  utility: number;
  investmentKept: number;
  sellerPay: number;
  mechanicBonus: number;
  ownerPay: number;
  closedAt: string | null;
  reopenCount: number;
}

export interface MonthCloseBody {
  sellerPay?: { accountId: string; amount: number };
  mechanicBonus?: { accountId: string; amount: number };
  owner: Array<{ accountId: string; amount: number }>;
}

export interface CloseRow {
  day: string;
  closedAt: string | null;
  closedBy: string | null;
  totalAsset: number;
  discrepancy: number;
  reopenCount: number;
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
