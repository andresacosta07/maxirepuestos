import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';
import type { Named, SellerProduct, SellerProductDetail } from '@maxi/shared';
import type { Page } from '../../lib/types';

export type { SellerProduct, SellerProductDetail } from '@maxi/shared';

export interface SellerFilterLists {
  categories: Named[];
  brands: Named[];
  positions: Named[];
  sides: Named[];
}

export type SellerSort = 'sku' | 'salePrice' | 'stockOnHand' | 'manufacturerRef' | 'category' | 'brand';

export interface SellerFilters {
  q: string;
  categoryId: string;
  brandId: string;
  positionId: string;
  sideId: string;
  status: '' | 'SOLD_OUT' | 'LOW' | 'ON_ORDER';
  inStock: boolean;
}

export interface SellerQuery extends SellerFilters {
  sort: SellerSort;
  dir: 'asc' | 'desc';
  page: number;
  pageSize: number;
}

function toParams(query: SellerQuery): string {
  const params = new URLSearchParams({ sort: query.sort, dir: query.dir, page: String(query.page), pageSize: String(query.pageSize) });
  if (query.q.trim()) params.set('q', query.q.trim());
  for (const key of ['categoryId', 'brandId', 'positionId', 'sideId'] as const) if (query[key]) params.set(key, query[key]);
  if (query.status) params.set('status', query.status);
  if (query.inStock) params.set('inStock', 'true');
  return params.toString();
}

/** `enabled` = false no pide nada (p. ej. el buscador de la venta mientras no hay al menos 2 letras). */
export const useSellerProducts = (query: SellerQuery, enabled = true) =>
  useQuery({
    queryKey: ['seller-products', query],
    queryFn: () => api.get<Page<SellerProduct>>(`/catalog/products?${toParams(query)}`),
    placeholderData: keepPreviousData,
    enabled,
  });

export const useSellerProduct = (id: string) =>
  useQuery({ queryKey: ['seller-product', id], queryFn: () => api.get<SellerProductDetail>(`/catalog/products/${id}`) });

export const useSellerFilterLists = () =>
  useQuery({ queryKey: ['seller-filters'], staleTime: 5 * 60_000, queryFn: () => api.get<SellerFilterLists>('/catalog/filters') });
