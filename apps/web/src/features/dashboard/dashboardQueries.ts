import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { Dashboard } from '@maxi/shared';
import { api } from '../../lib/api';

export interface DashboardFilters {
  from: string;
  to: string;
  /** '' = todas las categorías. */
  categoryId: string;
  coverDays: number;
}

/**
 * Los datos del tablero para unos filtros. Al cambiar un filtro se conserva lo anterior (más tenue) mientras llega lo nuevo:
 * la pantalla no salta ni parpadea.
 */
export function useDashboard(filters: DashboardFilters) {
  const params = new URLSearchParams({ from: filters.from, to: filters.to, coverDays: String(filters.coverDays) });
  if (filters.categoryId) params.set('categoryId', filters.categoryId);
  return useQuery({
    queryKey: ['dashboard', filters],
    queryFn: () => api.get<Dashboard>(`/dashboard?${params.toString()}`),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });
}
