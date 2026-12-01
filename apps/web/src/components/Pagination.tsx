import { formatInt } from '../lib/format';
import { PAGE_SIZES, pageRange } from '../lib/pagination';
import { ChevronIcon } from './Icons';

interface Props {
  /** Para el id del selector «Por página» (debe ser único en la pantalla). */
  id: string;
  page: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
  onPageSize: (size: number) => void;
}

/**
 * El pie de una lista larga (Inventario, Ventas): «Mostrando 1–25 de 1.593», cuántos por página y las flechas de página.
 * B-20 de AUDITORIA.md: un solo componente en lugar de dos copias.
 */
export function Pagination({ id, page, pageSize, total, onPage, onPageSize }: Props) {
  const { first, last, pages } = pageRange(page, pageSize, total);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3 text-sm">
      <p className="tabular text-muted" aria-live="polite">
        Mostrando {formatInt(first)}–{formatInt(last)} de {formatInt(total)}
      </p>
      <div className="flex items-center gap-2">
        <label htmlFor={id} className="text-muted">
          Por página
        </label>
        <select id={id} className="input !min-h-9 w-auto" value={pageSize} onChange={(e) => onPageSize(Number(e.target.value))}>
          {PAGE_SIZES.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
        <button type="button" className="btn btn-secondary !min-h-9 !px-2" onClick={() => onPage(page - 1)} disabled={page <= 1} aria-label="Página anterior">
          <ChevronIcon direction="left" />
        </button>
        <span className="tabular min-w-16 text-center">
          {page} / {pages}
        </span>
        <button
          type="button"
          className="btn btn-secondary !min-h-9 !px-2"
          onClick={() => onPage(page + 1)}
          disabled={page >= pages}
          aria-label="Página siguiente"
        >
          <ChevronIcon direction="right" />
        </button>
      </div>
    </div>
  );
}
