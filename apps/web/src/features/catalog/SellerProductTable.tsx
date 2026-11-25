import { formatCop } from '@maxi/shared';
import { BoxIcon, SortIcon } from '../../components/Icons';
import { dash, formatInt } from '../../lib/format';
import { StockBadge } from '../inventory/StockBadge';
import type { SellerProduct, SellerSort } from './sellerQueries';

interface Props {
  products: SellerProduct[];
  loading: boolean;
  sort: SellerSort;
  dir: 'asc' | 'desc';
  onSort: (field: SellerSort) => void;
  onOpen: (product: SellerProduct) => void;
  onClear: () => void;
  hasFilters: boolean;
  /** Inside Ventas: adds the part to the sale being built. */
  onAdd?: (product: SellerProduct) => void;
}

/** Position and side are shown instead of the supplier (the supplier is in the detail). They cannot be sorted. */
const COLUMNS: Array<{ field: SellerSort | null; label: string; align?: 'right' }> = [
  { field: 'sku', label: 'SKU' },
  { field: 'brand', label: 'Marca' },
  { field: 'manufacturerRef', label: 'Producto' },
  { field: 'category', label: 'Categoría' },
  { field: null, label: 'Posición' },
  { field: null, label: 'Lado' },
  { field: 'stockOnHand', label: 'Stock', align: 'right' },
  { field: 'salePrice', label: 'Precio', align: 'right' },
];

const locationsOf = (p: SellerProduct): string => dash(p.locations.map((l) => l.code).join(', '));

/** Units plus the status badge (Agotado / Stock bajo / Disponible) and «Pedido realizado» when more is on its way. */
function Stock({ product, stacked }: { product: SellerProduct; stacked?: boolean }) {
  return (
    <span className={`inline-flex gap-1.5 ${stacked ? 'flex-col items-end' : 'flex-wrap items-center'}`}>
      {product.inStock && <span className="tabular text-base font-semibold">{formatInt(product.stockOnHand)}</span>}
      <StockBadge status={product.stockStatus} shortfall={0} onOrder={product.onOrder} stacked={stacked} />
    </span>
  );
}

function Empty({ hasFilters, onClear }: { hasFilters: boolean; onClear: () => void }) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
      <span className="grid h-14 w-14 place-items-center rounded-2xl bg-accent-soft text-accent">
        <BoxIcon size={28} />
      </span>
      <h3 className="text-lg font-semibold">{hasFilters ? 'No encontramos productos' : 'Aún no hay productos'}</h3>
      {hasFilters && (
        <>
          <p className="max-w-sm text-sm text-muted">Prueba con otra palabra o quita algún filtro.</p>
          <button type="button" onClick={onClear} className="btn btn-primary mt-1">
            Limpiar búsqueda y filtros
          </button>
        </>
      )}
    </div>
  );
}

function AddButton({ product, onAdd, className = '' }: { product: SellerProduct; onAdd: (product: SellerProduct) => void; className?: string }) {
  return (
    <button
      type="button"
      className={`btn btn-primary !min-h-9 !px-3 text-sm ${className}`}
      disabled={!product.inStock}
      title={product.inStock ? 'Agregar a la venta' : 'Agotado: no se puede vender'}
      aria-label={`Agregar ${product.brand.name} ${product.manufacturerRef} a la venta`}
      onClick={(e) => {
        e.stopPropagation();
        onAdd(product);
      }}
    >
      Agregar
    </button>
  );
}

export function SellerProductTable({ products, loading, sort, dir, onSort, onOpen, onClear, hasFilters, onAdd }: Props) {
  if (!loading && products.length === 0) return <Empty hasFilters={hasFilters} onClear={onClear} />;

  return (
    <>
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full min-w-[880px] text-left text-sm">
          <caption className="sr-only">Productos. Usa los títulos de columna para ordenar.</caption>
          <thead className="text-xs uppercase tracking-wide text-muted">
            <tr>
              {COLUMNS.map((c) => (
                <th
                  key={c.label}
                  scope="col"
                  className={`px-3 py-3 font-semibold ${c.align === 'right' ? 'text-right' : ''}`}
                  aria-sort={c.field && sort === c.field ? (dir === 'asc' ? 'ascending' : 'descending') : undefined}
                >
                  {c.field ? (
                    <button
                      type="button"
                      onClick={() => c.field && onSort(c.field)}
                      className={`inline-flex items-center gap-1 rounded-md uppercase tracking-wide hover:text-text ${sort === c.field ? 'text-text' : ''}`}
                    >
                      {c.label}
                      <SortIcon state={sort === c.field ? dir : 'none'} />
                    </button>
                  ) : (
                    c.label
                  )}
                </th>
              ))}
              {onAdd && (
                <th scope="col" className="px-3 py-3">
                  <span className="sr-only">Agregar a la venta</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {loading
              ? Array.from({ length: 8 }, (_, i) => (
                  <tr key={i} className="border-t border-line">
                    <td colSpan={COLUMNS.length + (onAdd ? 1 : 0)} className="px-3 py-3">
                      <div className="skeleton h-9 w-full" />
                    </td>
                  </tr>
                ))
              : products.map((p) => (
                  <tr key={p.id} onClick={() => onOpen(p)} className="cursor-pointer border-t border-line transition-colors hover:bg-accent-soft">
                    <td className="tabular whitespace-nowrap px-3 py-3 font-mono text-xs text-muted">{p.sku}</td>
                    <td className="whitespace-nowrap px-3 py-3 font-semibold">{p.brand.name}</td>
                    <td className="max-w-[22rem] px-3 py-3">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpen(p);
                        }}
                        className="block w-full text-left"
                        aria-label={`Ver detalle de ${p.brand.name} ${p.manufacturerRef}`}
                      >
                        <span className="font-semibold">{p.manufacturerRef}</span>
                        <span className="mt-0.5 line-clamp-1 block text-muted">{p.applicationText}</span>
                      </button>
                    </td>
                    <td className="px-3 py-3">
                      <span className="block">{p.category.name}</span>
                      <span className="block text-xs text-muted">Ubic.: {locationsOf(p)}</span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3">{dash(p.position?.name)}</td>
                    <td className="whitespace-nowrap px-3 py-3">{dash(p.side?.name)}</td>
                    <td className="px-3 py-3 text-right">
                      <Stock product={p} stacked />
                    </td>
                    <td className="tabular whitespace-nowrap px-3 py-3 text-right text-base font-semibold">{formatCop(p.salePrice)}</td>
                    {onAdd && (
                      <td className="px-3 py-3 text-right">
                        <AddButton product={p} onAdd={onAdd} />
                      </td>
                    )}
                  </tr>
                ))}
          </tbody>
        </table>
      </div>

      <ul className="divide-y divide-line md:hidden" aria-label="Productos">
        {loading
          ? Array.from({ length: 5 }, (_, i) => (
              <li key={i} className="p-4">
                <div className="skeleton h-20 w-full" />
              </li>
            ))
          : products.map((p) => (
              <li key={p.id}>
                <button type="button" onClick={() => onOpen(p)} className="block w-full p-4 text-left transition-colors hover:bg-accent-soft">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold uppercase tracking-wide text-accent">{p.brand.name}</p>
                      <p className="font-semibold">{p.manufacturerRef}</p>
                      <p className="line-clamp-2 text-sm text-muted">{p.applicationText}</p>
                    </div>
                    <p className="tabular shrink-0 text-base font-semibold">{formatCop(p.salePrice)}</p>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                    <span className="font-mono">{p.sku}</span>
                    <span>{p.category.name}</span>
                    {p.position && <span>Pos.: {p.position.name}</span>}
                    {p.side && <span>Lado: {p.side.name}</span>}
                    <span>Ubic.: {locationsOf(p)}</span>
                  </div>
                  <div className="mt-2 text-sm">
                    <Stock product={p} />
                  </div>
                </button>
                {onAdd && (
                  <div className="px-4 pb-4">
                    <AddButton product={p} onAdd={onAdd} className="w-full" />
                  </div>
                )}
              </li>
            ))}
      </ul>
    </>
  );
}
