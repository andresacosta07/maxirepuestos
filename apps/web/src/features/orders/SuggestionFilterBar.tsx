import { ClearFiltersButton } from '../../components/ClearFiltersButton';
import { FilterBar } from '../../components/FilterBar';
import { FilterSelect } from '../../components/FilterSelect';
import { ChevronIcon, SearchIcon } from '../../components/Icons';
import type { Option } from '../../components/Select';
import { activeFilterCount } from '../../lib/filters';
import { formatInt } from '../../lib/format';
import { EMPTY_SUGGESTION_FILTERS, type SuggestionFilters } from './suggestionFilters';

/** Lo que se marca de una vez (sobre lo que se ve) y el conteo de lo marcado. */
export interface SelectionActions {
  total: number;
  chosen: number;
  onRecent: () => void;
  onSoldOut: () => void;
  onAll: () => void;
  onNone: () => void;
}

interface Props {
  filters: SuggestionFilters;
  onChange: (filters: SuggestionFilters) => void;
  suppliers: readonly Option[];
  categories: readonly string[];
  brands: readonly string[];
  /** «Incluir los que aún no llegan al objetivo» (trae más productos de la API). */
  includeShortfall: boolean;
  onIncludeShortfall: (value: boolean) => void;
  /** null = no hay nada que se pueda pedir a la vista (p. ej. solo «sin proveedor»). */
  selection: SelectionActions | null;
  onFoldAll: (folded: boolean) => void;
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

/** Una píldora de atajo (el mismo estilo de los atajos de período del Tablero). */
function Pill({ label, hint, onClick, tone = 'default' }: { label: string; hint: string; onClick: () => void; tone?: 'default' | 'muted' }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={hint}
      className={`rounded-full border px-3 py-1.5 text-sm font-medium transition-colors ${
        tone === 'muted'
          ? 'border-line bg-surface text-muted hover:border-danger/50 hover:text-danger'
          : 'border-line bg-surface text-text hover:border-accent hover:bg-accent-soft'
      }`}
    >
      {label}
    </button>
  );
}

/** Cuánto va marcado: número grande y una barra de avance con el color de la marca. */
function SelectionMeter({ chosen, total }: { chosen: number; total: number }) {
  const pct = total > 0 ? Math.round((chosen / total) * 100) : 0;
  return (
    <div className="min-w-[11rem]" role="status" aria-label={`${chosen} de ${total} productos marcados`}>
      <p className="text-sm">
        <strong className="tabular text-lg text-text">{formatInt(chosen)}</strong>
        <span className="text-muted"> de {formatInt(total)} marcados</span>
      </p>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-2" aria-hidden="true">
        <div className="h-full rounded-full bg-primary transition-[width] duration-300" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/**
 * El panel de «Por pedir» (2026-12-02, pedido del usuario: filtros y botones ordenados en un solo lugar). Arriba la búsqueda, la
 * casilla de «no llegan al objetivo» y «Limpiar filtros»; luego los filtros; abajo cuánto va marcado, los atajos para marcar
 * (solo sobre lo que se ve) y desplegar/recoger; al pie, lo que muestra el filtro.
 */
export function SuggestionFilterBar(props: Props) {
  const { filters, onChange, selection } = props;
  const set = <K extends keyof SuggestionFilters>(key: K, value: SuggestionFilters[K]) => onChange({ ...filters, [key]: value });
  const active = activeFilterCount(Object.values(filters));
  const scope = active > 0 ? ' de lo que se ve' : '';
  return (
    <section className="card overflow-hidden" aria-label="Buscar y marcar productos por pedir" data-tour="orders-panel">
      <FilterBar
        tour="orders-filters"
        extras={
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="h-4 w-4 accent-[var(--color-primary)]"
              checked={props.includeShortfall}
              onChange={(e) => props.onIncludeShortfall(e.target.checked)}
            />
            Incluir los que no llegan al objetivo
          </label>
        }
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
              placeholder="Busca por vehículo, marca, referencia o SKU… (ej. jetta)"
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
          options={props.suppliers}
          allLabel="Todos los proveedores"
        />
        <FilterSelect
          id="sg-category"
          label="Categoría"
          value={filters.category}
          onChange={(v) => set('category', v)}
          options={asOptions(props.categories)}
          allLabel="Todas las categorías"
        />
        <FilterSelect
          id="sg-brand"
          label="Marca"
          value={filters.brand}
          onChange={(v) => set('brand', v)}
          options={asOptions(props.brands)}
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

      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 bg-surface-2/40 px-4 py-3">
        {selection && <SelectionMeter chosen={selection.chosen} total={selection.total} />}
        {selection && (
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={`Marcar rápido${scope}`}>
            <span className="mr-1 text-xs font-semibold uppercase tracking-wide text-muted">Marcar{scope}</span>
            <Pill label="Ventas recientes" hint="Marca solo lo que se acabó por ventas de los últimos días" onClick={selection.onRecent} />
            <Pill label="Agotados" hint="Marca solo lo que está en cero" onClick={selection.onSoldOut} />
            <Pill label="Todo" hint="Marca todos los productos (menos los sin proveedor)" onClick={selection.onAll} />
            <Pill label="Ninguno" hint="Desmarca todo" onClick={selection.onNone} tone="muted" />
          </div>
        )}
        <div className="ml-auto flex overflow-hidden rounded-xl border border-line" role="group" aria-label="Grupos de proveedores">
          <button
            type="button"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium text-text transition-colors hover:bg-accent-soft"
            onClick={() => props.onFoldAll(false)}
          >
            <ChevronIcon direction="down" size={16} /> Desplegar
          </button>
          <span className="w-px bg-line" aria-hidden="true" />
          <button
            type="button"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium text-text transition-colors hover:bg-accent-soft"
            onClick={() => props.onFoldAll(true)}
          >
            <ChevronIcon direction="up" size={16} /> Recoger
          </button>
        </div>
      </div>

      <p className="border-t border-line px-4 py-2 text-xs text-muted" role="status">
        {active > 0 ? (
          <>
            Mostrando <strong className="tabular text-text">{formatInt(props.shown)}</strong> de <span className="tabular">{formatInt(props.total)}</span>{' '}
            productos.
            {props.hiddenPicked > 0 &&
              ` ${formatInt(props.hiddenPicked)} ${props.hiddenPicked === 1 ? 'marcado no se ve' : 'marcados no se ven'} por el filtro: siguen marcados y entran al pedido.`}
          </>
        ) : (
          'La casilla del título de cada proveedor marca o desmarca todo su grupo; cada subgrupo tiene la suya.'
        )}
      </p>
    </section>
  );
}
