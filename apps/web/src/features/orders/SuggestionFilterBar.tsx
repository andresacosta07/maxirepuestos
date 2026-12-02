import { ClearFiltersButton } from '../../components/ClearFiltersButton';
import { FilterBar } from '../../components/FilterBar';
import { FilterSelect } from '../../components/FilterSelect';
import { SearchIcon } from '../../components/Icons';
import type { Option } from '../../components/Select';
import { activeFilterCount } from '../../lib/filters';
import { formatInt } from '../../lib/format';
import { EMPTY_SUGGESTION_FILTERS, type SuggestionFilters } from './suggestionFilters';

interface Props {
  filters: SuggestionFilters;
  onChange: (filters: SuggestionFilters) => void;
  suppliers: readonly Option[];
  categories: readonly string[];
  brands: readonly string[];
  /** Cuántos productos se ven con los filtros y cuántos hay en total. */
  shown: number;
  total: number;
  /** Productos marcados que el filtro esconde (siguen marcados y entran al pedido). */
  hiddenPicked: number;
}

const MARKED_OPTIONS: Option[] = [
  { value: 'YES', label: 'Solo marcados' },
  { value: 'NO', label: 'Solo sin marcar' },
];

const asOptions = (values: readonly string[]): Option[] => values.map((v) => ({ value: v, label: v }));

/** Búsqueda y filtros de «Por pedir»: la misma barra de Inventario y Ventas (components/FilterBar). */
export function SuggestionFilterBar({ filters, onChange, suppliers, categories, brands, shown, total, hiddenPicked }: Props) {
  const set = <K extends keyof SuggestionFilters>(key: K, value: SuggestionFilters[K]) => onChange({ ...filters, [key]: value });
  const active = activeFilterCount(Object.values(filters));
  return (
    <section className="card" aria-label="Buscar en los productos por pedir">
      <FilterBar
        tour="orders-filters"
        clear={<ClearFiltersButton count={active} onClear={() => onChange(EMPTY_SUGGESTION_FILTERS)} />}
        search={
          <div className="relative">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted">
              <SearchIcon size={18} />
            </span>
            <label htmlFor="suggestion-search" className="sr-only">
              Buscar en los productos por pedir
            </label>
            <input
              id="suggestion-search"
              type="search"
              className="input !pl-10"
              placeholder="Busca por marca, referencia, vehículo o SKU… (ej. monroe jetta)"
              value={filters.q}
              onChange={(e) => set('q', e.target.value)}
              autoComplete="off"
            />
          </div>
        }
      >
        <FilterSelect
          id="sg-supplier"
          label="Proveedor"
          value={filters.supplierId}
          onChange={(v) => set('supplierId', v)}
          options={suppliers}
          allLabel="Todos los proveedores"
        />
        <FilterSelect
          id="sg-category"
          label="Categoría"
          value={filters.category}
          onChange={(v) => set('category', v)}
          options={asOptions(categories)}
          allLabel="Todas las categorías"
        />
        <FilterSelect
          id="sg-brand"
          label="Marca"
          value={filters.brand}
          onChange={(v) => set('brand', v)}
          options={asOptions(brands)}
          allLabel="Todas las marcas"
        />
        <FilterSelect
          id="sg-marked"
          label="Marcados"
          value={filters.marked}
          onChange={(v) => set('marked', v as SuggestionFilters['marked'])}
          options={MARKED_OPTIONS}
          allLabel="Marcados y sin marcar"
        />
      </FilterBar>
      {active > 0 && (
        <p className="px-4 py-2 text-sm text-muted" role="status">
          Mostrando <strong className="tabular text-text">{formatInt(shown)}</strong> de <span className="tabular">{formatInt(total)}</span> productos.
          {hiddenPicked > 0 &&
            ` ${formatInt(hiddenPicked)} ${hiddenPicked === 1 ? 'producto marcado no se ve' : 'productos marcados no se ven'} por el filtro: siguen marcados y entran al pedido.`}
        </p>
      )}
    </section>
  );
}
