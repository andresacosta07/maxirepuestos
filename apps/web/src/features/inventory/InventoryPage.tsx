import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ClearFiltersButton } from '../../components/ClearFiltersButton';
import { activeFilterCount } from '../../lib/filters';
import { AlertIcon, BoxIcon, ChevronIcon, DownloadIcon, LayersIcon, PlusIcon, SearchIcon, TruckIcon, UploadIcon } from '../../components/Icons';
import { formatInt } from '../../lib/format';
import { MoreMenu } from '../../components/MoreMenu';
import { Select, type Option } from '../../components/Select';
import {
  WITH_SUPPLIER,
  WITHOUT_SUPPLIER,
  filterParams,
  useCatalogs,
  useProductCount,
  useProducts,
  type ProductFilters,
  type SortField,
  type StatusFilter,
} from '../../lib/queries';
import { usePageFor } from '../../lib/usePageFor';
import { ImportDialog } from './ImportDialog';
import { ProductFormDialog } from './ProductFormDialog';
import { ProductDialog } from './product/ProductDialog';
import { ProductTable } from './ProductTable';
import { StockMinDialog } from './StockMinDialog';
import { useDebounced } from './useDebounced';

const PAGE_SIZES = [10, 25, 50, 100] as const;
const EMPTY_FILTERS = { categoryId: '', brandId: '', supplierId: '', status: '' as StatusFilter, includeInactive: false };

const STATUS_OPTIONS: Array<{ value: StatusFilter; label: string }> = [
  { value: '', label: 'Todos los estados' },
  { value: 'SOLD_OUT', label: 'Agotados' },
  { value: 'LOW', label: 'Stock bajo' },
  { value: 'SHORT', label: 'Faltan para el objetivo' },
  { value: 'OK', label: 'Disponibles' },
  { value: 'ON_ORDER', label: 'Con pedido realizado' },
];

function isTypingTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
}

type Tone = 'accent' | 'warn' | 'danger';
const TONES: Record<Tone, string> = { accent: 'bg-accent-soft text-accent', warn: 'bg-warn-soft text-warn', danger: 'bg-danger-soft text-danger' };

interface SummaryCardProps {
  icon: ReactNode;
  label: string;
  /** The count query: loading shows a placeholder, a failure shows a message (it keeps retrying by itself). */
  count: { data: number | undefined; isError: boolean };
  tone: Tone;
  active?: boolean;
  onClick?: () => void;
  hint?: string;
}

function SummaryCard(props: SummaryCardProps) {
  const { data, isError } = props.count;
  const body = (
    <>
      <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl ${TONES[props.tone]}`}>{props.icon}</span>
      <span className="text-left">
        {data !== undefined ? (
          <span className="tabular block text-2xl font-semibold leading-tight">{formatInt(data)}</span>
        ) : isError ? (
          <span className="block text-sm font-semibold text-danger" role="status">
            Sin datos · reintentando…
          </span>
        ) : (
          <span className="skeleton my-1 block h-6 w-12" aria-label="Cargando" />
        )}
        <span className="block text-sm text-muted">{props.label}</span>
      </span>
    </>
  );
  const base = 'card flex items-center gap-4 p-4';
  return props.onClick ? (
    <button
      type="button"
      onClick={props.onClick}
      aria-pressed={props.active}
      title={props.hint}
      className={`${base} transition-colors hover:border-accent ${props.active ? '!border-accent ring-2 ring-accent/30' : ''}`}
    >
      {body}
    </button>
  ) : (
    <div className={base}>{body}</div>
  );
}

function FilterSelect(props: { id: string; label: string; value: string; onChange: (value: string) => void; options: readonly Option[]; allLabel?: string }) {
  return (
    <div className="min-w-44">
      <label htmlFor={props.id} className="sr-only">
        {props.label}
      </label>
      <Select id={props.id} options={props.options} value={props.value} onChange={props.onChange} emptyLabel={props.allLabel} />
    </div>
  );
}

const toOptions = (items: readonly { id: string; name: string; isActive?: boolean }[] | undefined): Option[] =>
  (items ?? []).map((i) => ({ value: i.id, label: i.name, inactive: i.isActive === false }));

export function InventoryPage() {
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [sort, setSort] = useState<SortField>('sku');
  const [dir, setDir] = useState<'asc' | 'desc'>('asc');
  const [pageSize, setPageSize] = useState<number>(25);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [stockMinOpen, setStockMinOpen] = useState(false);
  const searchInput = useRef<HTMLInputElement>(null);

  const q = useDebounced(search);
  // Cualquier cambio de filtro vuelve a la primera página (en el mismo render, sin petición doble).
  const [page, setPage] = usePageFor(JSON.stringify([q, filters, pageSize]));
  const activeFilters: ProductFilters = { q, ...filters };
  const hasFilters = search.trim() !== '' || Object.values(filters).some((v) => v !== '' && v !== false);

  const products = useProducts({ ...activeFilters, sort, dir, page, pageSize });
  const total = useProductCount('');
  // Products without a supplier rarely rotate: the alerts count only the ones that have a supplier (Pedidos shows the rest as information).
  const soldOut = useProductCount('SOLD_OUT', true);
  const low = useProductCount('LOW', true);
  const onOrder = useProductCount('ON_ORDER');
  const catalogs = useCatalogs();

  // «/» salta al buscador (como en muchas apps modernas).
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== '/' || isTypingTarget(event.target) || document.querySelector('[role="dialog"]')) return;
      event.preventDefault();
      searchInput.current?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const clear = () => {
    setSearch('');
    setFilters(EMPTY_FILTERS);
  };

  const toggleStatus = (status: StatusFilter) => setFilters((f) => ({ ...f, status: f.status === status ? '' : status, supplierId: '' }));
  /** The alert cards list exactly what they count: that state, only products with a supplier. */
  const toggleAlert = (status: StatusFilter) =>
    setFilters((f) =>
      f.status === status && f.supplierId === WITH_SUPPLIER ? { ...f, status: '', supplierId: '' } : { ...f, status, supplierId: WITH_SUPPLIER },
    );

  const toggleSort = (field: SortField) => {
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
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold">Inventario</h1>
          <p className="text-muted">Consulta, busca y controla el stock de tus repuestos.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn btn-primary" onClick={() => setCreateOpen(true)} data-tour="new-product">
            <PlusIcon size={18} /> Nuevo producto
          </button>
          <MoreMenu
            tour="more-actions"
            label="Más acciones: Excel y stock mínimo"
            items={[
              {
                icon: <UploadIcon size={18} />,
                label: 'Importar desde Excel',
                description: 'Carga muchos productos con la plantilla. Te mostramos qué pasaría antes de guardar.',
                onSelect: () => setImportOpen(true),
              },
              {
                icon: <DownloadIcon size={18} />,
                label: 'Exportar a Excel',
                description: hasFilters ? 'Descarga lo que estás viendo (con tu búsqueda y filtros).' : 'Descarga todo el inventario.',
                href: `/api/products/export.xlsx?${filterParams(activeFilters).toString()}`,
                download: true,
              },
              {
                icon: <LayersIcon size={18} />,
                label: 'Cambiar stock mínimo',
                description: hasFilters
                  ? 'Pone el mismo stock mínimo a todos los productos que estás viendo.'
                  : 'Primero busca o filtra los productos que quieres cambiar.',
                onSelect: () => setStockMinOpen(true),
              },
            ]}
          />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" data-tour="summary">
        <SummaryCard
          icon={<BoxIcon />}
          label="Productos en inventario"
          count={total}
          tone="accent"
          active={!hasFilters}
          hint="Quitar todos los filtros y ver todos los productos"
          onClick={clear}
        />
        <SummaryCard
          icon={<AlertIcon />}
          label="Agotados"
          count={soldOut}
          tone="danger"
          active={filters.status === 'SOLD_OUT' && filters.supplierId === WITH_SUPPLIER}
          hint="Ver los agotados que tienen proveedor"
          onClick={() => toggleAlert('SOLD_OUT')}
        />
        <SummaryCard
          icon={<AlertIcon />}
          label="Con stock bajo"
          count={low}
          tone="warn"
          active={filters.status === 'LOW' && filters.supplierId === WITH_SUPPLIER}
          hint="Ver los de stock bajo que tienen proveedor"
          onClick={() => toggleAlert('LOW')}
        />
        <SummaryCard
          icon={<TruckIcon />}
          label="Con pedido en camino"
          count={onOrder}
          tone="accent"
          active={filters.status === 'ON_ORDER'}
          hint="Ver los que ya tienen pedido"
          onClick={() => toggleStatus('ON_ORDER')}
        />
      </div>

      <section className="card" aria-label="Lista de productos">
        <div className="space-y-3 border-b border-line p-4">
          <div className="relative" data-tour="search">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted">
              <SearchIcon size={18} />
            </span>
            <label htmlFor="search" className="sr-only">
              Buscar productos
            </label>
            <input
              id="search"
              ref={searchInput}
              type="search"
              className="input !pl-10 pr-12"
              placeholder="Busca por marca, referencia o vehículo… (ej. monroe jetta)"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              autoComplete="off"
            />
            <kbd
              className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 rounded-md border border-line bg-surface-2 px-1.5 text-xs text-muted sm:block"
              aria-hidden="true"
            >
              /
            </kbd>
          </div>

          <div className="flex flex-wrap items-center gap-3" data-tour="filters">
            <FilterSelect
              id="f-status"
              label="Estado del stock"
              value={filters.status}
              onChange={(v) => setFilters((f) => ({ ...f, status: v as StatusFilter }))}
              options={STATUS_OPTIONS.filter((o) => o.value !== '')}
              allLabel={STATUS_OPTIONS.find((o) => o.value === '')?.label}
            />
            <FilterSelect
              id="f-cat"
              label="Categoría"
              value={filters.categoryId}
              onChange={(v) => setFilters((f) => ({ ...f, categoryId: v }))}
              options={toOptions(catalogs.data?.categories)}
              allLabel="Todas las categorías"
            />
            <FilterSelect
              id="f-brand"
              label="Marca"
              value={filters.brandId}
              onChange={(v) => setFilters((f) => ({ ...f, brandId: v }))}
              options={toOptions(catalogs.data?.brands)}
              allLabel="Todas las marcas"
            />
            <FilterSelect
              id="f-supplier"
              label="Proveedor"
              value={filters.supplierId}
              onChange={(v) => setFilters((f) => ({ ...f, supplierId: v }))}
              options={[
                { value: WITH_SUPPLIER, label: 'CON PROVEEDOR' },
                { value: WITHOUT_SUPPLIER, label: 'SIN PROVEEDOR' },
                ...toOptions(catalogs.data?.suppliers),
              ]}
              allLabel="Todos los proveedores"
            />
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="h-4 w-4 accent-[var(--color-primary)]"
                checked={filters.includeInactive}
                onChange={(e) => setFilters((f) => ({ ...f, includeInactive: e.target.checked }))}
              />
              Mostrar desactivados
            </label>
            <ClearFiltersButton count={activeFilterCount([search, ...Object.values(filters)])} onClear={clear} />
          </div>
        </div>

        <div data-tour="table" aria-busy={products.isFetching}>
          {products.isError ? (
            <div className="flex flex-col items-center gap-3 px-6 py-14 text-center" role="alert">
              <span className="text-danger">
                <AlertIcon size={28} />
              </span>
              <p className="font-semibold">No pudimos cargar los productos</p>
              <p className="text-sm text-muted">{products.error.message}</p>
              <button type="button" className="btn btn-secondary" onClick={() => void products.refetch()}>
                Reintentar
              </button>
            </div>
          ) : (
            <ProductTable
              products={data?.items ?? []}
              loading={products.isPending}
              sort={sort}
              dir={dir}
              onSort={toggleSort}
              onOpen={(p) => setSelectedId(p.id)}
              hasFilters={hasFilters}
              onEmptyAction={hasFilters ? clear : () => setImportOpen(true)}
            />
          )}
        </div>

        {data && data.total > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3 text-sm">
            <p className="tabular text-muted" aria-live="polite">
              Mostrando {formatInt(first)}–{formatInt(last)} de {formatInt(data.total)}
            </p>
            <div className="flex items-center gap-2">
              <label htmlFor="page-size" className="text-muted">
                Por página
              </label>
              <select id="page-size" className="input !min-h-9 w-auto" value={pageSize} onChange={(e) => setPageSize(Number(e.target.value))}>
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

      {selectedId && <ProductDialog productId={selectedId} onClose={() => setSelectedId(null)} />}
      {importOpen && <ImportDialog onClose={() => setImportOpen(false)} />}
      {stockMinOpen && <StockMinDialog filters={activeFilters} hasFilters={hasFilters} visibleCount={data?.total} onClose={() => setStockMinOpen(false)} />}
      {createOpen && <ProductFormDialog onClose={() => setCreateOpen(false)} onCreated={(id) => setSelectedId(id)} />}
    </div>
  );
}
