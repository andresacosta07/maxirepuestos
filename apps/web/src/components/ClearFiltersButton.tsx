import { CloseIcon } from './Icons';

/**
 * «Limpiar filtros»: siempre en el mismo lugar (al final de la fila de filtros), para que se encuentre fácil. Con filtros
 * puestos se resalta y dice cuántos son; sin filtros queda visible pero apagado.
 */
export function ClearFiltersButton({ count, onClear }: { count: number; onClear: () => void }) {
  const active = count > 0;
  return (
    <button
      type="button"
      onClick={onClear}
      disabled={!active}
      title={active ? 'Quitar la búsqueda y todos los filtros' : 'No hay filtros puestos'}
      aria-label={`Limpiar filtros${active ? ` (${count})` : ''}`}
      className={`inline-flex min-h-10 items-center gap-2 whitespace-nowrap rounded-xl border px-3 text-sm font-semibold transition-colors ${
        active ? 'border-danger/50 bg-danger-soft text-danger hover:border-danger' : 'cursor-not-allowed border-line text-muted opacity-60'
      }`}
    >
      <CloseIcon size={16} />
      {/* En celular dice solo «Limpiar» para caber en la misma línea que la casilla. */}
      Limpiar<span className="hidden sm:inline"> filtros</span>
      {active ? ` (${count})` : ''}
    </button>
  );
}
