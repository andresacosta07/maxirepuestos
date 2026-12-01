import { useState } from 'react';
import { ClearFiltersButton } from '../../components/ClearFiltersButton';
import { FilterBar } from '../../components/FilterBar';
import { FilterSelect, toOptions } from '../../components/FilterSelect';
import { Pagination } from '../../components/Pagination';
import { activeFilterCount } from '../../lib/filters';
import { usePageFor } from '../../lib/usePageFor';
import { SearchIcon } from '../../components/Icons';
import type { Option } from '../../components/Select';
import { useDebounced } from '../inventory/useDebounced';
import { SellerProductDialog } from './SellerProductDialog';
import { SellerProductTable } from './SellerProductTable';
import { useSellerFilterLists, useSellerProducts, type SellerFilters, type SellerProduct, type SellerSort } from './sellerQueries';

const EMPTY_FILTERS: SellerFilters = { q: '', categoryId: '', brandId: '', positionId: '', sideId: '', status: '', inStock: false };

const STATUS_OPTIONS: Option[] = [
  { value: 'SOLD_OUT', label: 'Agotados' },
  { value: 'LOW', label: 'Stock bajo' },
  { value: 'ON_ORDER', label: 'Pedido en camino' },
];

/**
 * Read-only product lookup inside Ventas: price, stock and status (so the salesperson can warn the administrator),
 * with no costs and no supplier column (the supplier is in the detail).
 */
export function ProductLookup({ onAdd }: { onAdd?: (product: SellerProduct) => void }) {
  const [filters, setFilters] = useState<SellerFilters>(EMPTY_FILTERS);
  const [sort, setSort] = useState<SellerSort>('sku');
  const [dir, setDir] = useState<'asc' | 'desc'>('asc');
  const [pageSize, setPageSize] = useState<number>(25);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const q = useDebounced(filters.q);
  // Cualquier cambio de filtro vuelve a la primera página (en el mismo render, sin petición doble). Se usa la búsqueda CON pausa
  // (q), no lo que se va escribiendo, para no pedir de más con cada tecla.
  const [page, setPage] = usePageFor(
    JSON.stringify([q, filters.categoryId, filters.brandId, filters.positionId, filters.sideId, filters.status, filters.inStock, pageSize]),
  );
  const lists = useSellerFilterLists();
  const products = useSellerProducts({ ...filters, q, sort, dir, page, pageSize });
  const hasFilters = Object.values(filters).some((v) => v !== '' && v !== false);

  const set = <K extends keyof SellerFilters>(key: K, value: SellerFilters[K]) => setFilters((f) => ({ ...f, [key]: value }));
  const toggleSort = (field: SellerSort) => {
    if (field === sort) setDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSort(field);
      setDir('asc');
    }
  };

  const data = products.data;

  return (
    <>
      <section className="card" aria-label="Consulta de productos">
        <FilterBar
          tour="sales-filters"
          extras={
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="h-4 w-4 accent-[var(--color-primary)]"
                checked={filters.inStock}
                onChange={(e) => set('inStock', e.target.checked)}
              />
              Solo con existencias
            </label>
          }
          clear={<ClearFiltersButton count={activeFilterCount(Object.values(filters))} onClear={() => setFilters(EMPTY_FILTERS)} />}
          search={
            <div className="relative" data-tour="sales-search">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted">
                <SearchIcon size={18} />
              </span>
              <label htmlFor="seller-search" className="sr-only">
                Buscar productos
              </label>
              <input
                id="seller-search"
                type="search"
                className="input !pl-10"
                placeholder="Busca por marca, referencia o vehículo… (ej. monroe jetta)"
                value={filters.q}
                onChange={(e) => set('q', e.target.value)}
                autoComplete="off"
              />
            </div>
          }
        >
          <FilterSelect
            id="s-status"
            label="Estado del stock"
            value={filters.status}
            onChange={(v) => set('status', v as SellerFilters['status'])}
            options={STATUS_OPTIONS}
            allLabel="Todos los estados"
          />
          <FilterSelect
            id="s-cat"
            label="Categoría"
            value={filters.categoryId}
            onChange={(v) => set('categoryId', v)}
            options={toOptions(lists.data?.categories)}
            allLabel="Todas las categorías"
          />
          <FilterSelect
            id="s-brand"
            label="Marca"
            value={filters.brandId}
            onChange={(v) => set('brandId', v)}
            options={toOptions(lists.data?.brands)}
            allLabel="Todas las marcas"
          />
          <FilterSelect
            id="s-pos"
            label="Posición"
            value={filters.positionId}
            onChange={(v) => set('positionId', v)}
            options={toOptions(lists.data?.positions)}
            allLabel="Todas las posiciones"
          />
          <FilterSelect
            id="s-side"
            label="Lado"
            value={filters.sideId}
            onChange={(v) => set('sideId', v)}
            options={toOptions(lists.data?.sides)}
            allLabel="Todos los lados"
          />
        </FilterBar>

        <div aria-busy={products.isFetching} data-tour="sales-table">
          {products.isError ? (
            <div className="flex flex-col items-center gap-3 px-6 py-14 text-center" role="alert">
              <p className="font-semibold">No pudimos cargar los productos</p>
              <p className="text-sm text-muted">{products.error.message}</p>
              <button type="button" className="btn btn-secondary" onClick={() => void products.refetch()}>
                Reintentar
              </button>
            </div>
          ) : (
            <SellerProductTable
              products={data?.items ?? []}
              loading={products.isPending}
              sort={sort}
              dir={dir}
              onSort={toggleSort}
              onOpen={(p) => setSelectedId(p.id)}
              onClear={() => setFilters(EMPTY_FILTERS)}
              hasFilters={hasFilters}
              onAdd={onAdd}
            />
          )}
        </div>

        {data && data.total > 0 && (
          <Pagination id="seller-page-size" page={page} pageSize={pageSize} total={data.total} onPage={setPage} onPageSize={setPageSize} />
        )}
      </section>

      {selectedId && <SellerProductDialog productId={selectedId} onClose={() => setSelectedId(null)} />}
    </>
  );
}
