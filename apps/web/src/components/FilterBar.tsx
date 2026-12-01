import type { ReactNode } from 'react';

interface Props {
  /** El campo de búsqueda. */
  search: ReactNode;
  /** Casillas que van junto a «Limpiar filtros» (p. ej. «Solo con existencias»). */
  extras?: ReactNode;
  /** El botón «Limpiar filtros». */
  clear: ReactNode;
  /** Los selectores de filtro. */
  children: ReactNode;
  /** Para la guía: marca la fila de filtros. */
  tour?: string;
}

/**
 * La barra de búsqueda y filtros de Inventario y Ventas (decisión del usuario 2026-12-01: que todo quede alineado). Arriba, la
 * búsqueda con las casillas y «Limpiar filtros» al final de la MISMA fila (nunca queda suelto en una línea aparte); abajo, los
 * filtros se reparten el ancho por igual y bajan de fila solos cuando la pantalla es angosta.
 */
export function FilterBar({ search, extras, clear, children, tour }: Props) {
  return (
    <div className="space-y-3 border-b border-line p-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="min-w-0 flex-[1_1_20rem]">{search}</div>
        {/* En celular ocupa toda la fila: la casilla a la izquierda y «Limpiar filtros» a la derecha. */}
        <div className="flex w-full flex-wrap items-center justify-between gap-x-4 gap-y-2 sm:ml-auto sm:w-auto">
          {extras}
          {clear}
        </div>
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(11rem,1fr))] gap-3" data-tour={tour}>
        {children}
      </div>
    </div>
  );
}
