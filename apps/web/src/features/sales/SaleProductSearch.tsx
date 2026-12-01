import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { formatCop } from '@maxi/shared';
import { ClearFiltersButton } from '../../components/ClearFiltersButton';
import { SearchIcon } from '../../components/Icons';
import { Select, type Option } from '../../components/Select';
import { activeFilterCount } from '../../lib/filters';
import { formatInt } from '../../lib/format';
import { StockBadge } from '../inventory/StockBadge';
import { useDebounced } from '../inventory/useDebounced';
import { useSellerFilterLists, useSellerProducts, type SellerProduct } from '../catalog/sellerQueries';
import { inSale, sellableFirst, type DraftLine } from './saleDraft';

/** Cuántos resultados se traen (la lista tiene su propio desplazamiento); si hay más, se pide afinar la búsqueda. */
const MAX_RESULTS = 20;
const MIN_LETTERS = 2;

interface Props {
  lines: readonly DraftLine[];
  onAdd: (product: SellerProduct) => void;
}

function ResultRow({
  product,
  lines,
  highlighted,
  onAdd,
  onHover,
}: {
  product: SellerProduct;
  lines: readonly DraftLine[];
  highlighted: boolean;
  onAdd: () => void;
  onHover: () => void;
}) {
  const { quantity, canAddMore } = inSale(lines, product);
  const row = useRef<HTMLLIElement>(null);
  // Al moverse con las flechas, el marcado siempre queda a la vista dentro de la lista.
  useEffect(() => {
    if (highlighted) row.current?.scrollIntoView({ block: 'nearest' });
  }, [highlighted]);
  const details = [product.category.name, product.position?.name, product.side?.name, product.locations.map((l) => l.code).join(', ')].filter(Boolean);
  return (
    <li
      ref={row}
      className={`flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2.5 text-sm sm:flex-nowrap ${highlighted ? 'bg-accent-soft' : ''}`}
      onMouseEnter={onHover}
    >
      <div className="min-w-0 flex-1">
        <p className="font-semibold">
          {product.brand.name} {product.manufacturerRef}
        </p>
        <p className="truncate text-xs text-muted" title={product.applicationText}>
          {product.applicationText}
        </p>
        <p className="text-xs text-muted">{details.join(' · ')}</p>
      </div>
      <div className="flex shrink-0 items-center gap-3">
        <span className="flex flex-col items-end gap-1">
          <span className="tabular font-semibold">{formatCop(product.salePrice)}</span>
          <span className="flex items-center gap-1.5">
            {product.inStock && <span className="tabular text-xs font-semibold">{formatInt(product.stockOnHand)}</span>}
            <StockBadge status={product.stockStatus} shortfall={0} onOrder={product.onOrder} />
          </span>
        </span>
        <span className="flex w-28 flex-col items-stretch gap-0.5 text-center">
          <button
            type="button"
            className="btn btn-primary !min-h-9 !px-3 text-sm"
            disabled={!canAddMore}
            title={!product.inStock ? 'Agotado: no se puede vender' : canAddMore ? 'Agregar a la venta' : 'Ya están en la venta todas las que hay'}
            aria-label={`Agregar ${product.brand.name} ${product.manufacturerRef} a la venta`}
            onClick={onAdd}
          >
            Agregar
          </button>
          {quantity > 0 && <span className="text-xs font-semibold text-ok">En la venta: {quantity}</span>}
        </span>
      </div>
    </li>
  );
}

const toOptions = (items: ReadonlyArray<{ id: string; name: string }> | undefined): Option[] => (items ?? []).map((i) => ({ value: i.id, label: i.name }));

/**
 * BUSCAR DENTRO DE LA VENTA (decisión del usuario 2026-12-01): en «Venta actual» se buscan y agregan repuestos sin cerrar la
 * ventana, con los filtros más usados (categoría y marca). Busca desde 2 letras o en cuanto se elige un filtro. Enter agrega el
 * resultado marcado, las flechas cambian de resultado y Esc borra lo escrito (no cierra la venta). Al agregar, el texto queda
 * seleccionado: se puede agregar otro de la misma lista o escribir encima para buscar algo nuevo.
 */
export function SaleProductSearch({ lines, onAdd }: Props) {
  const [text, setText] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [brandId, setBrandId] = useState('');
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const lists = useSellerFilterLists();
  const q = useDebounced(text).trim();
  const searching = q.length >= MIN_LETTERS || categoryId !== '' || brandId !== '';
  const results = useSellerProducts(
    { q, categoryId, brandId, positionId: '', sideId: '', status: '', inStock: false, sort: 'sku', dir: 'asc', page: 1, pageSize: MAX_RESULTS },
    searching,
  );
  const pick = (set: (value: string) => void) => (value: string) => {
    set(value);
    setActive(0);
    // Después de que el selector devuelve el foco a su botón: el cursor vuelve al buscador para seguir con Enter.
    requestAnimationFrame(() => input.current?.focus());
  };
  function clearAll() {
    setText('');
    setCategoryId('');
    setBrandId('');
    setActive(0);
    input.current?.focus();
  }
  const items = searching ? sellableFirst(results.data?.items ?? []) : [];
  const total = searching ? (results.data?.total ?? 0) : 0;
  const current = Math.min(active, Math.max(items.length - 1, 0));

  function add(product: SellerProduct | undefined) {
    if (!product || !inSale(lines, product).canAddMore) return;
    onAdd(product);
    input.current?.select();
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive(Math.min(Math.max(current + step, 0), Math.max(items.length - 1, 0)));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      add(items[current]);
    } else if (event.key === 'Escape' && text !== '') {
      // Esc borra la búsqueda; solo con el campo vacío cierra la ventana.
      event.stopPropagation();
      setText('');
    }
  }

  return (
    <div className="space-y-2" data-tour="sale-search">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-[1_1_18rem]">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted">
            <SearchIcon size={18} />
          </span>
          <label htmlFor="sale-product-search" className="sr-only">
            Agregar un repuesto a la venta
          </label>
          <input
            ref={input}
            id="sale-product-search"
            type="search"
            className="input !pl-10"
            placeholder="Busca por marca, referencia o vehículo… (ej. monroe jetta)"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setActive(0);
            }}
            onKeyDown={onKeyDown}
            autoComplete="off"
            aria-describedby="sale-search-help"
            data-autofocus
          />
        </div>
        <div className="min-w-0 flex-[1_1_10rem] sm:max-w-52">
          <label htmlFor="sale-search-category" className="sr-only">
            Categoría
          </label>
          <Select
            id="sale-search-category"
            options={toOptions(lists.data?.categories)}
            value={categoryId}
            onChange={pick(setCategoryId)}
            emptyLabel="Todas las categorías"
          />
        </div>
        <div className="min-w-0 flex-[1_1_10rem] sm:max-w-52">
          <label htmlFor="sale-search-brand" className="sr-only">
            Marca
          </label>
          <Select id="sale-search-brand" options={toOptions(lists.data?.brands)} value={brandId} onChange={pick(setBrandId)} emptyLabel="Todas las marcas" />
        </div>
        <ClearFiltersButton count={activeFilterCount([text, categoryId, brandId])} onClear={clearAll} />
      </div>
      <p id="sale-search-help" className="text-xs text-muted">
        Enter agrega el marcado · flechas ↑ ↓ para cambiar · Esc borra la búsqueda.
      </p>

      {searching && (
        <div aria-live="polite">
          {results.isError ? (
            <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">{results.error.message}</p>
          ) : results.isPending ? (
            <p className="px-1 text-sm text-muted">Buscando…</p>
          ) : items.length === 0 ? (
            <p className="rounded-xl bg-surface-2 px-4 py-3 text-center text-sm text-muted">
              No encontramos repuestos{q ? ` con «${q}»` : ''}
              {categoryId || brandId ? ' con esos filtros' : ''}.
            </p>
          ) : (
            <>
              <ul
                className={`max-h-[19rem] divide-y divide-line overflow-y-auto rounded-xl border border-line transition-opacity ${results.isFetching ? 'opacity-60' : ''}`}
                aria-label="Resultados de la búsqueda"
              >
                {items.map((product, index) => (
                  <ResultRow
                    key={product.id}
                    product={product}
                    lines={lines}
                    highlighted={index === current}
                    onAdd={() => add(product)}
                    onHover={() => setActive(index)}
                  />
                ))}
              </ul>
              {total > items.length && (
                <p className="mt-1 px-1 text-xs text-muted">
                  Se muestran {items.length} de {formatInt(total)}. Escribe algo más (otra palabra de la referencia o del vehículo)
                  {categoryId && brandId ? '' : ' o elige categoría y marca'} para encontrarlo.
                </p>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
