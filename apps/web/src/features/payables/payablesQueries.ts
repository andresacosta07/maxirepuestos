import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AccountKind, PayableKind, PayableStatus, RecurringKind } from '@maxi/shared';
import { api } from '../../lib/api';

export interface PayableItem {
  id: string;
  kind: PayableKind;
  description: string;
  reference: string | null;
  supplier: { id: string; name: string } | null;
  purchaseOrderId: string | null;
  period: string | null;
  amount: number;
  paidTotal: number;
  balance: number;
  dueDate: string | null;
  /** The date printed on the supplier's invoice (the libro fiscal uses it; null = the day it was registered). */
  invoiceDate: string | null;
  status: PayableStatus;
  createdAt: string;
  voidedAt: string | null;
  voidReason: string | null;
  /** Days until the deadline (negative = late). */
  daysToDue: number | null;
  /** Whether the money the books hold reaches this bill (earliest deadline first). Null before the opening balances exist. */
  reach: { covered: boolean; shortfall: number } | null;
}

export interface PayablesList {
  today: string;
  items: PayableItem[];
  summary: {
    openCount: number;
    openTotal: number;
    overdueTotal: number;
    soonTotal: number;
    available: number | null;
    /** The cost of what was sold this month: the money meant to pay the suppliers' invoices. */
    soldCostThisMonth: number;
  };
  accounts: Array<{ id: string; name: string; kind: AccountKind; balance: number }>;
}

export interface PayableDetail extends PayableItem {
  payments: Array<{ id: string; day: string; amount: number; note: string | null; account: string; user: string }>;
}

export interface RecurringBillRow {
  id: string;
  name: string;
  kind: RecurringKind;
  amount: number;
  dueDay: number;
  isActive: boolean;
}

export const usePayables = (status: 'OPEN' | 'PAID' | 'ALL') =>
  useQuery({ queryKey: ['payables', 'list', status], queryFn: () => api.get<PayablesList>(`/payables?status=${status}`) });
export const usePayable = (id: string) => useQuery({ queryKey: ['payables', 'detail', id], queryFn: () => api.get<PayableDetail>(`/payables/${id}`) });
export interface PayableAlerts {
  overdue: number;
  dueSoon: number;
  days: number;
  items: Array<{ id: string; description: string; dueDate: string | null; balance: number; daysToDue: number | null }>;
}

/** Bills late or due soon (menu reminder). Asking for it also creates this month's fixed bills the first time. */
export const usePayableAlerts = (enabled: boolean) =>
  useQuery({
    queryKey: ['payables', 'alerts'],
    queryFn: () => api.get<PayableAlerts>('/payables/alerts'),
    enabled,
    refetchInterval: 15 * 60_000,
  });

export const useRecurringBills = () => useQuery({ queryKey: ['payables', 'recurring'], queryFn: () => api.get<RecurringBillRow[]>('/payables/recurring') });

/** Every change refreshes the bills and the cash screens (a payment moves the accounts). */
export function usePayableActions() {
  const client = useQueryClient();
  const done = () => {
    void client.invalidateQueries({ queryKey: ['payables'] });
    void client.invalidateQueries({ queryKey: ['cash'] });
  };
  return {
    create: useMutation({ mutationFn: (body: Record<string, unknown>) => api.postJson<PayableDetail>('/payables', body), onSuccess: done }),
    update: useMutation({
      mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) => api.patchJson<PayableDetail>(`/payables/${id}`, body),
      onSuccess: done,
    }),
    pay: useMutation({
      mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) => api.postJson<PayableDetail>(`/payables/${id}/pay`, body),
      onSuccess: done,
    }),
    voidPayment: useMutation({
      mutationFn: ({ entryId, reason }: { entryId: string; reason: string }) => api.postJson<PayableDetail>(`/payables/payments/${entryId}/void`, { reason }),
      onSuccess: done,
    }),
    voidPayable: useMutation({
      mutationFn: ({ id, reason }: { id: string; reason: string }) => api.postJson<PayableDetail>(`/payables/${id}/void`, { reason }),
      onSuccess: done,
    }),
    createRecurring: useMutation({
      mutationFn: (body: Record<string, unknown>) => api.postJson<RecurringBillRow>('/payables/recurring', body),
      onSuccess: done,
    }),
    updateRecurring: useMutation({
      mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) => api.patchJson<RecurringBillRow>(`/payables/recurring/${id}`, body),
      onSuccess: done,
    }),
    generate: useMutation({
      mutationFn: (month: string) => api.postJson<{ month: string; created: number }>('/payables/recurring/generate', { month }),
      onSuccess: done,
    }),
    undoGenerate: useMutation({
      mutationFn: (month: string) => api.postJson<{ month: string; voided: number; withPayments: number }>('/payables/recurring/undo', { month }),
      onSuccess: done,
    }),
  };
}
