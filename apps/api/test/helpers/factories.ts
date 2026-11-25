import assert from 'node:assert/strict';
import type { TestApp } from './test-app';

let counter = 0;

export interface ProductBody {
  id: string;
  sku: string;
  manufacturerRef: string;
  applicationText: string;
  stockOnHand: number;
  stockStatus: string;
  salePrice: number;
  costNet: number | null;
  costWithIva: number | null;
  onOrder: number;
  isActive: boolean;
  supplier: { id: string; name: string } | null;
  position: { name: string } | null;
}

/** Creates a product through the API (a FILTROS one by default: it needs no position or side). Fails the test if it is rejected. */
export async function createProduct(app: TestApp, overrides: Record<string, unknown> = {}): Promise<ProductBody> {
  counter += 1;
  const res = await app.request<ProductBody>('POST', '/products', {
    categoryId: app.ids.filtro,
    brandId: app.ids.brand,
    manufacturerRef: `ref-${counter}`,
    applicationText: 'chevrolet spark',
    costGross: 100000,
    ...overrides,
  });
  assert.equal(res.status, 201, `No se pudo crear el producto: ${JSON.stringify(res.body)}`);
  return res.body;
}

export const move = (app: TestApp, productId: string, type: 'IN' | 'OUT' | 'ADJUST_IN' | 'ADJUST_OUT', quantity: number, reason = 'prueba') =>
  app.request('POST', '/stock-movements', { productId, type, quantity, reason });

export const getProduct = async (app: TestApp, id: string): Promise<ProductBody> => (await app.request<ProductBody>('GET', `/products/${id}`)).body;

/** A short pause so two records created one after the other never share the same timestamp. */
export const tick = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms));
