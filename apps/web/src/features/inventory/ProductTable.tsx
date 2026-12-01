import { formatCop } from '@maxi/shared';
import { BoxIcon, SortIcon } from '../../components/Icons';
import { dash, formatInt } from '../../lib/format';
import type { SortField } from '../../lib/queries';
import type { Product } from '../../lib/types';
import { StockBadge } from './StockBadge';

interface Props {
  products: Product[];
  loading: boolean;
  sort: SortField;
  dir: 'asc' | 'desc';
  onSort: (field: SortField) => void;
  onOpen: (product: Product) => void;
  onEmptyAction: () => void;
  hasFilters: boolean;
}

// The SKU column is hidden to keep the table narrow (the SKU is in the detail and in the search). Position and side cannot be sorted.
const COLUMNS: Array<{ field: SortField | null; key: string; label: string; align?: 'right' }> = [
  { field: 'brand', key: 'brand', label: 'Marca' },
  { field: 'manufacturerRef', key: 'ref', label: 'Producto' },
  { field: null, key: 'position', label: 'Posición' },
  { field: null, key: 'side', label: 'Lado' },
  { field: 'category', key: 'category', label: 'Categoría' },
  { field: 'supplier', key: 'supplier', label: 'Proveedor' },
  { field: 'stockOnHand', key: 'stock', label: 'Stock', align: 'right' },
  { field: 'salePrice', key: 'price', label: 'Precio', align: 'right' },
];

const locationsOf = (p: Product): string => dash(p.locations.map((l) => l.code).join(', '));

function SkeletonRows() {
  return (
    <>
      {Array.from({ length: 8 }, (_, i) => (
        <tr key={i} className="border-t border-line">
          <td colSpan={COLUMNS.length} className="px-4 py-3">
            <div className="skeleton h-9 w-full" />
          </td>
        </tr>
      ))}
    </>
  );
}

function EmptyState({ hasFilters, onAction }: { hasFilters: boolean; onAction: () => void }) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
      <span className="grid h-14 w-14 place-items-center rounded-2xl bg-accent-soft text-accent">
        <BoxIcon size={28} />
      </span>
      <h3 className="text-lg font-semibold">{hasFilters ? 'No encontramos productos' : 'Aún no hay productos'}</h3>
      <p className="max-w-sm text-sm text-muted">
        {hasFilters ? 'Prueba con otra palabra o quita algún filtro.' : 'Empieza cargando tu inventario desde un Excel. Te guiamos paso a paso.'}
      </p>
      <button type="button" onClick={onAction} className="btn btn-primary mt-1">
        {hasFilters ? 'Limpiar búsqueda y filtros' : 'Importar productos'}
      </button>
    </div>
  );
}

export function ProductTable({ products, loading, sort, dir, onSort, onOpen, onEmptyAction, hasFilters }: Props) {
  if (!loading && products.length === 0) return <EmptyState hasFilters={hasFilters} onAction={onEmptyAction} />;

  return (
    <>
      {/* Desktop / tablet: table */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full min-w-[920px] text-left text-sm">
          <caption className="sr-only">Inventario de productos. Usa los títulos de columna para ordenar.</caption>
          <thead className="text-xs uppercase tracking-wide text-muted">
            <tr>
              {COLUMNS.map((c) => {
                const field = c.field;
                return (
                  <th
                    key={c.key}
                    scope="col"
                    className={`px-4 py-3 font-semibold ${c.align === 'right' ? 'text-right' : ''}`}
                    aria-sort={field && sort === field ? (dir === 'asc' ? 'ascending' : 'descending') : undefined}
                  >
                    {field ? (
                      <button
                        type="button"
                        onClick={() => onSort(field)}
                        className={`inline-flex items-center gap-1 rounded-md uppercase tracking-wide hover:text-text ${sort === field ? 'text-text' : ''}`}
                      >
                        {c.label}
                        <SortIcon state={sort === field ? dir : 'none'} />
                      </button>
                    ) : (
                      c.label
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <SkeletonRows />
            ) : (
              products.map((p) => (
                <tr
                  key={p.id}
                  onClick={() => onOpen(p)}
                  className={`cursor-pointer border-t border-line transition-colors hover:bg-accent-soft ${p.isActive ? '' : 'bg-surface-2/60'}`}
                >
                  <td className="whitespace-nowrap px-4 py-3 font-semibold">{p.brand.name}</td>
                  <td className="max-w-[22rem] px-4 py-3">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpen(p);
                      }}
                      className="block w-full text-left"
                      aria-label={`Ver detalle de ${p.brand.name} ${p.manufacturerRef}`}
                    >
                      <span className="font-semibold">
                        {p.manufacturerRef}
                        {!p.isActive && <span className="badge ml-2 bg-danger-soft text-danger">Desactivado</span>}
                      </span>
                      <span className="mt-0.5 line-clamp-1 block text-muted">{p.applicationText}</span>
                    </button>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">{dash(p.position?.name)}</td>
                  <td className="whitespace-nowrap px-4 py-3">{dash(p.side?.name)}</td>
                  <td className="px-4 py-3">
                    <span className="block">{p.category.name}</span>
                    <span className="block text-xs text-muted">Ubic.: {locationsOf(p)}</span>
                  </td>
                  <td className="px-4 py-3">{p.supplier ? p.supplier.name : <span className="text-muted">Sin proveedor</span>}</td>
                  <td className="px-4 py-3 text-right">
                    <span className="tabular block text-base font-semibold">
                      {formatInt(p.stockOnHand)} <span className="text-xs font-normal text-muted">/ obj. {formatInt(p.targetStock)}</span>
                    </span>
                    <StockBadge status={p.stockStatus} shortfall={p.shortfall} onOrder={p.onOrder} stacked />
                  </td>
                  <td className="tabular whitespace-nowrap px-4 py-3 text-right text-base font-semibold">{formatCop(p.salePrice)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Phone: cards */}
      <ul className="divide-y divide-line md:hidden" aria-label="Productos">
        {loading
          ? Array.from({ length: 5 }, (_, i) => (
              <li key={i} className="p-4">
                <div className="skeleton h-20 w-full" />
              </li>
            ))
          : products.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => onOpen(p)}
                  className={`block w-full p-4 text-left transition-colors hover:bg-accent-soft ${p.isActive ? '' : 'bg-surface-2/60'}`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold uppercase tracking-wide text-accent">{p.brand.name}</p>
                      <p className="font-semibold">{p.manufacturerRef}</p>
                      <p className="line-clamp-2 text-sm text-muted">{p.applicationText}</p>
                    </div>
                    <p className="tabular shrink-0 text-base font-semibold">{formatCop(p.salePrice)}</p>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                    <span>{p.category.name}</span>
                    {p.position && <span>Pos.: {p.position.name}</span>}
                    {p.side && <span>Lado: {p.side.name}</span>}
                    <span>{p.supplier ? p.supplier.name : 'Sin proveedor'}</span>
                    <span>Ubic.: {locationsOf(p)}</span>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <StockBadge status={p.stockStatus} shortfall={p.shortfall} onOrder={p.onOrder} />
                    <span className="tabular text-sm">
                      {formatInt(p.stockOnHand)} / obj. {formatInt(p.targetStock)}
                    </span>
                  </div>
                </button>
              </li>
            ))}
      </ul>
    </>
  );
}
