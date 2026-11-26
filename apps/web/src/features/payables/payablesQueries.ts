import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { PayableAlerts, PayableDetail, PayablesList, RecurringBillRow } from '@maxi/shared';
import { api } from '../../lib/api';
import { refreshBusinessData } from '../../lib/refresh';

// Las respuestas de Cuentas por pagar tienen su tipo en packages/shared (M-14 de AUDITORIA.md).
export type { PayableAlerts, PayableDetail, PayableItem, PayablesList, RecurringBillRow } from '@maxi/shared';

export const usePayables = (status: 'OPEN' | 'PAID' | 'ALL') =>
  useQuery({ queryKey: ['payables', 'list', status], queryFn: () => api.get<PayablesList>(`/payables?status=${status}`) });
export const usePayable = (id: string) => useQuery({ queryKey: ['payables', 'detail', id], queryFn: () => api.get<PayableDetail>(`/payables/${id}`) });
/** Facturas vencidas o por vencer (aviso del menú). Pedirlo también crea las facturas fijas del mes la primera vez. */
export const usePayableAlerts = (enabled: boolean) =>
  useQuery({
    queryKey: ['payables', 'alerts'],
    queryFn: () => api.get<PayableAlerts>('/payables/alerts'),
    enabled,
    refetchInterval: 15 * 60_000,
  });

export const useRecurringBills = () => useQuery({ queryKey: ['payables', 'recurring'], queryFn: () => api.get<RecurringBillRow[]>('/payables/recurring') });

/** Cada cambio refresca las facturas, la caja (un pago mueve las cuentas) y el libro fiscal (las compras). */
export function usePayableActions() {
  const client = useQueryClient();
  const done = () => refreshBusinessData(client);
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
