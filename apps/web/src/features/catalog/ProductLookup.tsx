import { useState } from 'react';
import { ClearFiltersButton } from '../../components/ClearFiltersButton';
import { activeFilterCount } from '../../lib/filters';
import { usePageFor } from '../../lib/usePageFor';
import { ChevronIcon, SearchIcon } from '../../components/Icons';
import { Select, type Option } from '../../components/Select';
import { formatInt } from '../../lib/format';
import { useDebounced } from '../inventory/useDebounced';
import { SellerProductDialog } from './SellerProductDialog';
import { SellerProductTable } from './SellerProductTable';
import { useSellerFilterLists, useSellerProducts, type SellerFilters, type SellerProduct, type SellerSort } from './sellerQueries';

const PAGE_SIZES = [10, 25, 50, 100] as const;
const EMPTY_FILTERS: SellerFilters = { q: '', categoryId: '', brandId: '', positionId: '', sideId: '', status: '', inStock: false };

const toOptions = (items: ReadonlyArray<{ id: string; name: string }> | undefined): Option[] => (items ?? []).map((i) => ({ value: i.id, label: i.name }));

function FilterSelect(props: { id: string; label: string; value: string; onChange: (value: string) => void; options: readonly Option[]; allLabel: string }) {
  return (
    <div className="min-w-44">
      <label htmlFor={props.id} className="sr-only">
        {props.label}
      </label>
      <Select id={props.id} options={props.options} value={props.value} onChange={props.onChange} emptyLabel={props.allLabel} />
    </div>
  );
}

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
  const first = data && data.total > 0 ? (data.page - 1) * data.pageSize + 1 : 0;
  const last = data ? Math.min(data.page * data.pageSize, data.total) : 0;
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <>
      <section className="card" aria-label="Consulta de productos">
        <div className="space-y-3 border-b border-line p-4">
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
          <div className="flex flex-wrap items-center gap-3" data-tour="sales-filters">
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
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="h-4 w-4 accent-[var(--color-primary)]"
                checked={filters.inStock}
                onChange={(e) => set('inStock', e.target.checked)}
              />
              Solo con existencias
            </label>
            <ClearFiltersButton count={activeFilterCount(Object.values(filters))} onClear={() => setFilters(EMPTY_FILTERS)} />
          </div>
        </div>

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
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3 text-sm">
            <p className="tabular text-muted" aria-live="polite">
              Mostrando {formatInt(first)}–{formatInt(last)} de {formatInt(data.total)}
            </p>
            <div className="flex items-center gap-2">
              <label htmlFor="seller-page-size" className="text-muted">
                Por página
              </label>
              <select id="seller-page-size" className="input !min-h-9 w-auto" value={pageSize} onChange={(e) => setPageSize(Number(e.target.value))}>
                {PAGE_SIZES.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn btn-secondary !min-h-9 !px-2"
                onClick={() => setPage((n) => n - 1)}
                disabled={page <= 1}
                aria-label="Página anterior"
              >
                <ChevronIcon direction="left" />
              </button>
              <span className="tabular min-w-16 text-center">
                {page} / {pages}
              </span>
              <button
                type="button"
                className="btn btn-secondary !min-h-9 !px-2"
                onClick={() => setPage((n) => n + 1)}
                disabled={page >= pages}
                aria-label="Página siguiente"
              >
                <ChevronIcon direction="right" />
              </button>
            </div>
          </div>
        )}
      </section>

      {selectedId && <SellerProductDialog productId={selectedId} onClose={() => setSelectedId(null)} />}
    </>
  );
}
