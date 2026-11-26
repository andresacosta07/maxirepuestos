import { formatInt } from '../lib/format';
import { ChevronIcon } from './Icons';

export interface PageInfo {
  total: number;
  page: number;
  pageSize: number;
}

/** «Mostrando 26–50 de 120» con los botones de página anterior y siguiente (común a las listas paginadas). */
export function Pager({ data, onPage }: { data: PageInfo; onPage: (page: number) => void }) {
  const pages = Math.max(1, Math.ceil(data.total / data.pageSize));
  const first = data.total === 0 ? 0 : (data.page - 1) * data.pageSize + 1;
  const last = Math.min(data.page * data.pageSize, data.total);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3 text-sm">
      <p className="tabular text-muted" aria-live="polite">
        Mostrando {formatInt(first)}–{formatInt(last)} de {formatInt(data.total)}
      </p>
      <div className="flex items-center gap-2">
        <button
          type="button"
          className="btn btn-secondary !min-h-9 !px-2"
          onClick={() => onPage(data.page - 1)}
          disabled={data.page <= 1}
          aria-label="Página anterior"
        >
          <ChevronIcon direction="left" />
        </button>
        <span className="tabular min-w-16 text-center">
          {data.page} / {pages}
        </span>
        <button
          type="button"
          className="btn btn-secondary !min-h-9 !px-2"
          onClick={() => onPage(data.page + 1)}
          disabled={data.page >= pages}
          aria-label="Página siguiente"
        >
          <ChevronIcon direction="right" />
        </button>
      </div>
    </div>
  );
}
