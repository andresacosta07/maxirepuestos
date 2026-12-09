import { useState } from 'react';
import { STOCK_STATUSES, STOCK_STATUS_LABELS } from '@maxi/shared';
import { CheckIcon, SearchIcon } from '../../components/Icons';
import { ClearFiltersButton } from '../../components/ClearFiltersButton';
import { FilterBar } from '../../components/FilterBar';
import { Pager } from '../../components/Pager';
import { PartName } from '../../components/PartName';
import { Select } from '../../components/Select';
import { activeFilterCount } from '../../lib/filters';
import { dash, formatInt } from '../../lib/format';
import { useCatalogs, useProducts, type StatusFilter } from '../../lib/queries';
import type { Product } from '../../lib/types';
import { StockBadge } from '../inventory/StockBadge';
import { useDebounced } from '../inventory/useDebounced';

interface Props {
  supplierId: string;
  supplierName: string;
  /** Productos que ya están en el borrador (se muestran como agregados). */
  inOrder: ReadonlySet<string>;
  onAdd: (product: Product) => void;
  onClose: () => void;
}

const PAGE_SIZE = 10;
const STATUS_OPTIONS = [...STOCK_STATUSES.map((s) => ({ value: s, label: STOCK_STATUS_LABELS[s] })), { value: 'ON_ORDER', label: 'Con pedido en camino' }];

/**
 * Catálogo del proveedor dentro del borrador (2026-12-09, pedido del usuario: buscar escribiendo era difícil). Abre mostrando de una
 * vez TODOS los productos activos del proveedor, los de menos stock primero, y se filtran por texto, categoría, marca y estado.
 * Cada fila se agrega con un toque; lo que ya está en el pedido queda marcado.
 */
export function SupplierCatalog({ supplierId, supplierName, inOrder, onAdd, onClose }: Props) {
  const [text, setText] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [brandId, setBrandId] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const q = useDebounced(text);
  const catalogs = useCatalogs();
  const products = useProducts({
    q,
    categoryId,
    brandId,
    supplierId,
    status: status as StatusFilter,
    includeInactive: false,
    sort: 'stockOnHand',
    dir: 'asc',
    page,
    pageSize: PAGE_SIZE,
  });
  const filtering = activeFilterCount([text, categoryId, brandId, status]) > 0;
  function clear() {
    setText('');
    setCategoryId('');
    setBrandId('');
    setStatus('');
    setPage(1);
  }
  /** Cualquier filtro nuevo vuelve a la primera página. */
  const change = (set: (value: string) => void) => (value: string) => {
    set(value);
    setPage(1);
  };
  const options = (list: ReadonlyArray<{ id: string; name: string; isActive: boolean }> | undefined) =>
    (list ?? []).filter((x) => x.isActive).map((x) => ({ value: x.id, label: x.name }));
  const items = products.data?.items ?? [];

  return (
    <section className="overflow-hidden rounded-xl border border-line bg-surface-2/40" aria-label={`Productos de ${supplierName}`}>
      <header className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
        <p className="text-sm font-semibold">
          Productos de {supplierName}
          <span className="font-normal text-muted"> · los de menos stock primero</span>
        </p>
        <button type="button" className="btn btn-ghost !min-h-8 !px-3 text-sm" onClick={onClose}>
          Cerrar
        </button>
      </header>

      {/* La misma barra de filtros de Ventas e Inventario (components/FilterBar), con su «Limpiar filtros». */}
      <FilterBar
        search={
          <div className="relative">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted">
              <SearchIcon size={18} />
            </span>
            <label htmlFor="catalog-search" className="sr-only">
              Buscar por marca, referencia o vehículo
            </label>
            <input
              id="catalog-search"
              type="search"
              className="input !pl-10"
              placeholder="Busca por marca, referencia o vehículo…"
              value={text}
              onChange={(e) => change(setText)(e.target.value)}
              autoComplete="off"
              data-autofocus
            />
          </div>
        }
        clear={<ClearFiltersButton count={activeFilterCount([text, categoryId, brandId, status])} onClear={clear} />}
      >
        <Select
          id="catalog-category"
          aria-label="Categoría"
          options={options(catalogs.data?.categories)}
          value={categoryId}
          onChange={change(setCategoryId)}
          emptyLabel="Todas las categorías"
          searchable
        />
        <Select
          id="catalog-brand"
          aria-label="Marca"
          options={options(catalogs.data?.brands)}
          value={brandId}
          onChange={change(setBrandId)}
          emptyLabel="Todas las marcas"
          searchable
        />
        <Select id="catalog-status" aria-label="Estado" options={STATUS_OPTIONS} value={status} onChange={change(setStatus)} emptyLabel="Todos los estados" />
      </FilterBar>

      {products.isPending ? (
        <div className="skeleton m-4 h-40" aria-label="Cargando productos" />
      ) : items.length === 0 ? (
        <p className="p-4 text-sm text-muted">
          {filtering ? 'Ningún producto de este proveedor coincide con los filtros.' : 'Este proveedor no tiene productos activos.'}
        </p>
      ) : (
        <div className="overflow-x-auto bg-surface">
          <table className="w-full min-w-[680px] text-left text-sm">
            <thead className="text-xs uppercase tracking-wide text-muted">
              <tr>
                <th scope="col" className="px-4 py-2">
                  Producto
                </th>
                <th scope="col" className="px-2 py-2">
                  Posición · lado
                </th>
                <th scope="col" className="px-2 py-2">
                  Estado
                </th>
                <th scope="col" className="px-2 py-2 text-right">
                  Stock
                </th>
                <th scope="col" className="px-4 py-2">
                  <span className="sr-only">Agregar</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map((p) => {
                const added = inOrder.has(p.id);
                return (
                  <tr key={p.id} className={`border-t border-line ${added ? 'bg-ok-soft/30' : ''}`}>
                    <td className="max-w-[22rem] px-4 py-2">
                      <PartName category={p.category.name} application={p.applicationText} brand={p.brand.name} partRef={p.manufacturerRef} sku={p.sku} />
                    </td>
                    <td className="whitespace-nowrap px-2 py-2 text-muted">
                      {dash(p.position?.name)} · {dash(p.side?.name)}
                    </td>
                    <td className="px-2 py-2">
                      <StockBadge status={p.stockStatus} shortfall={p.shortfall} onOrder={p.onOrder} />
                    </td>
                    <td className="tabular whitespace-nowrap px-2 py-2 text-right">
                      {formatInt(p.stockOnHand)} <span className="text-xs text-muted">/ obj. {formatInt(p.targetStock)}</span>
                    </td>
                    <td className="px-4 py-2 text-right">
                      {added ? (
                        <span className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-semibold text-ok">
                          <CheckIcon size={14} /> En el pedido
                        </span>
                      ) : (
                        <button type="button" className="btn btn-outline-accent !min-h-8 !px-3 text-sm" onClick={() => onAdd(p)}>
                          + Agregar
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {products.data && products.data.total > PAGE_SIZE && <Pager data={products.data} onPage={setPage} />}
        </div>
      )}
    </section>
  );
}
