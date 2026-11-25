import { useState } from 'react';
import { SearchIcon } from '../../components/Icons';
import { useProducts } from '../../lib/queries';
import type { Product } from '../../lib/types';
import { useDebounced } from '../inventory/useDebounced';

interface Props {
  /** Products that cannot be chosen (already in the order). */
  excludeIds: readonly string[];
  onPick: (product: Product) => void;
  onClose: () => void;
}

/** Search an existing product by brand, reference or vehicle, and pick it. */
export function ProductPicker({ excludeIds, onPick, onClose }: Props) {
  const [text, setText] = useState('');
  const q = useDebounced(text);
  const search = useProducts({
    q,
    categoryId: '',
    brandId: '',
    supplierId: '',
    status: '',
    includeInactive: false,
    sort: 'sku',
    dir: 'asc',
    page: 1,
    pageSize: 8,
  });
  const ready = q.trim().length >= 2;
  const results = (search.data?.items ?? []).filter((p) => !excludeIds.includes(p.id));

  return (
    <div className="space-y-3 rounded-xl border border-line bg-surface-2/40 p-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-semibold">Agregar un producto que llegó</p>
        <button type="button" className="btn btn-ghost !min-h-8 !px-3 text-sm" onClick={onClose}>
          Cerrar
        </button>
      </div>
      <div className="relative">
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted">
          <SearchIcon size={18} />
        </span>
        <label htmlFor="picker-search" className="sr-only">
          Buscar un producto
        </label>
        <input
          id="picker-search"
          type="search"
          className="input !pl-10"
          placeholder="Busca por marca, referencia o vehículo…"
          value={text}
          onChange={(e) => setText(e.target.value)}
          autoComplete="off"
          data-autofocus
        />
      </div>
      {!ready && <p className="text-xs text-muted">Escribe al menos 2 letras.</p>}
      {ready && !search.isFetching && results.length === 0 && <p className="text-sm text-muted">No hay productos que coincidan (o ya están en el pedido).</p>}
      {ready && results.length > 0 && (
        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
          {results.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-accent-soft"
                onClick={() => onPick(p)}
              >
                <span className="min-w-0">
                  <span className="font-semibold">
                    {p.brand.name} · {p.manufacturerRef}
                  </span>
                  <span className="block truncate text-xs text-muted">{p.applicationText}</span>
                </span>
                <span className="shrink-0 text-xs text-muted">
                  <span className="font-mono">{p.sku}</span> · stock {p.stockOnHand}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
