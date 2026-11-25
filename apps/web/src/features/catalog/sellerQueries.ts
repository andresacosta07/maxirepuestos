import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';
import type { Named, Page } from '../../lib/types';

/** What the salesperson may see of a product: no cost, discount, VAT, profit or supplier (the supplier is only in the detail). */
export interface SellerProduct {
  id: string;
  sku: string;
  barcode: string | null;
  category: Named;
  brand: Named;
  manufacturerRef: string;
  applicationText: string;
  position: Named | null;
  side: Named | null;
  locations: Array<{ id: string; code: string; isPrimary: boolean }>;
  salePrice: number;
  stockOnHand: number;
  inStock: boolean;
  /** Only SOLD_OUT / LOW / OK: the minimum and target numbers are never sent to the salesperson. */
  stockStatus: 'SOLD_OUT' | 'LOW' | 'OK';
  /** Units still to arrive from a purchase order already placed. */
  onOrder: number;
}

export interface SellerProductDetail extends SellerProduct {
  supplier: Named | null;
}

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

export const useSellerProducts = (query: SellerQuery) =>
  useQuery({
    queryKey: ['seller-products', query],
    queryFn: () => api.get<Page<SellerProduct>>(`/catalog/products?${toParams(query)}`),
    placeholderData: keepPreviousData,
  });

export const useSellerProduct = (id: string) =>
  useQuery({ queryKey: ['seller-product', id], queryFn: () => api.get<SellerProductDetail>(`/catalog/products/${id}`) });

export const useSellerFilterLists = () =>
  useQuery({ queryKey: ['seller-filters'], staleTime: 5 * 60_000, queryFn: () => api.get<SellerFilterLists>('/catalog/filters') });
