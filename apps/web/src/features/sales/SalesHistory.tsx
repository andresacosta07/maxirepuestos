import { useState } from 'react';
import { usePageFor } from '../../lib/usePageFor';
import { SALE_STATUSES, SALE_STATUS_LABELS, bogotaDay, formatCop } from '@maxi/shared';
import { ChevronIcon, SearchIcon, TagIcon } from '../../components/Icons';
import { dash, formatDateTime, formatInt } from '../../lib/format';
import { accountLook } from '../cash/accountStyle';
import { useDebounced } from '../inventory/useDebounced';
import { collectedRange } from './collectedRange';
import { SaleDetailDialog } from './SaleDetailDialog';
import { SalesCollectedSummary } from './SalesCollectedSummary';
import { STATUS_STYLE } from './saleStatus';
import { useSaleOptions, useSales, useSalesCollected, type SaleFilters } from './salesQueries';

const EMPTY: SaleFilters = { q: '', from: '', to: '', status: '', page: 1 };

/** Ventas realizadas: search by customer name, phone, plate, model, consecutive or day; open a sale to see it, add a payment or (admin) void it. */
export function SalesHistory() {
  const [filters, setFilters] = useState<SaleFilters>(EMPTY);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const q = useDebounced(filters.q);
  // Cualquier cambio de filtro vuelve a la primera página (en el mismo render, sin petición doble).
  const [page, setPage] = usePageFor(JSON.stringify([q, filters.from, filters.to, filters.status]));
  const sales = useSales({ ...filters, q, page });
  const hasFilters = filters.q !== '' || filters.from !== '' || filters.to !== '' || filters.status !== '';
  const invalidRange = filters.from !== '' && filters.to !== '' && filters.from > filters.to;

  // «Cobrado» por cuenta: el período de las fechas de arriba (sin fechas, hoy), para comparar con el cierre de caja.
  const today = bogotaDay(new Date());
  const collected = useSalesCollected(collectedRange(filters.from, filters.to, today));
  // El tipo de cada cuenta (efectivo o digital) da su color, el mismo del cierre de caja.
  const kindOf = new Map((useSaleOptions().data?.accounts ?? []).map((a) => [a.id, a.kind]));

  const set = (patch: Partial<SaleFilters>) => setFilters((f) => ({ ...f, ...patch }));
  const data = sales.data;
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <section className="card" aria-label="Ventas realizadas">
      <div className="space-y-3 border-b border-line p-4" data-tour="sales-history-filters">
        <div className="relative">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted">
            <SearchIcon size={18} />
          </span>
          <label htmlFor="sales-search" className="sr-only">
            Buscar ventas
          </label>
          <input
            id="sales-search"
            type="search"
            className="input !pl-10"
            placeholder="Busca por nombre, teléfono, placa, modelo o número de venta (ej. ABC123)"
            value={filters.q}
            onChange={(e) => set({ q: e.target.value })}
            autoComplete="off"
          />
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor="sales-from" className="mb-1 block text-xs text-muted">
              Desde
            </label>
            <input id="sales-from" type="date" className="input" value={filters.from} onChange={(e) => set({ from: e.target.value })} />
          </div>
          <div>
            <label htmlFor="sales-to" className="mb-1 block text-xs text-muted">
              Hasta
            </label>
            <input id="sales-to" type="date" className="input" value={filters.to} onChange={(e) => set({ to: e.target.value })} />
          </div>
          <div>
            <label htmlFor="sales-status" className="mb-1 block text-xs text-muted">
              Estado
            </label>
            <select id="sales-status" className="input" value={filters.status} onChange={(e) => set({ status: e.target.value as SaleFilters['status'] })}>
              <option value="">Todas</option>
              {SALE_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {SALE_STATUS_LABELS[s]}
                </option>
              ))}
            </select>
          </div>
          {hasFilters && (
            <button type="button" className="btn btn-ghost" onClick={() => setFilters(EMPTY)}>
              Limpiar
            </button>
          )}
        </div>
        {invalidRange && <p className="text-xs font-medium text-danger">La fecha «desde» no puede ser posterior a «hasta».</p>}
      </div>

      {collected.data && !invalidRange && <SalesCollectedSummary data={collected.data} today={today} fetching={collected.isPlaceholderData} />}

      {sales.isError ? (
        <div className="flex flex-col items-center gap-3 px-6 py-14 text-center" role="alert">
          <p className="font-semibold">No pudimos cargar las ventas</p>
          <p className="text-sm text-muted">{sales.error.message}</p>
          <button type="button" className="btn btn-secondary" onClick={() => void sales.refetch()}>
            Reintentar
          </button>
        </div>
      ) : !data ? (
        <div className="space-y-2 p-4">
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} className="skeleton h-10 w-full" />
          ))}
        </div>
      ) : data.items.length === 0 ? (
        <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
          <span className="grid h-14 w-14 place-items-center rounded-2xl bg-accent-soft text-accent">
            <TagIcon size={28} />
          </span>
          <h3 className="text-lg font-semibold">{hasFilters ? 'No encontramos ventas' : 'Aún no hay ventas'}</h3>
          {hasFilters && <p className="text-sm text-muted">Prueba con otra palabra, otra fecha o quita algún filtro.</p>}
        </div>
      ) : (
        <div className="overflow-x-auto" aria-busy={sales.isFetching}>
          <table className="w-full min-w-[980px] text-left text-sm">
            <caption className="sr-only">Ventas realizadas</caption>
            <thead className="text-xs uppercase tracking-wide text-muted">
              <tr>
                {['Venta', 'Fecha', 'Cliente', 'Vehículo', 'Total', 'Pagado con', 'Saldo', 'Estado'].map((h, i) => (
                  <th key={h} scope="col" className={`px-3 py-3 font-semibold ${i === 4 || i === 6 ? 'text-right' : ''}`}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.items.map((s) => (
                <tr key={s.id} onClick={() => setSelectedId(s.id)} className="cursor-pointer border-t border-line transition-colors hover:bg-accent-soft">
                  <td className="whitespace-nowrap px-3 py-3 font-mono text-xs font-semibold">
                    <button
                      type="button"
                      className="rounded-md text-left"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedId(s.id);
                      }}
                      aria-label={`Ver la venta ${s.code}`}
                    >
                      {s.code}
                    </button>
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-muted">{formatDateTime(s.createdAt)}</td>
                  <td className="px-3 py-3">
                    <span className="block font-semibold">{dash(s.customerName)}</span>
                    <span className="block text-xs text-muted">{dash(s.customerPhone)}</span>
                  </td>
                  <td className="px-3 py-3">
                    <span className="block font-semibold">{dash(s.vehiclePlate)}</span>
                    <span className="block text-xs text-muted">{dash(s.vehicleModel)}</span>
                  </td>
                  <td className="tabular whitespace-nowrap px-3 py-3 text-right font-semibold">{formatCop(s.total)}</td>
                  <td className="px-3 py-3">
                    {s.paidBy.length === 0 ? (
                      <span className="text-muted">—</span>
                    ) : (
                      // Un renglón por cuenta, con el valor alineado a la derecha: se lee igual con una o con varias formas de pago.
                      <ul className="grid min-w-[13rem] grid-cols-[auto_1fr_auto] items-center gap-x-2 gap-y-1 text-sm">
                        {s.paidBy.map((p) => (
                          <li key={p.accountId} className="contents">
                            <span
                              className="h-2.5 w-2.5 rounded-full"
                              style={{ background: accountLook({ name: p.account, kind: kindOf.get(p.accountId) ?? '' }).fill }}
                              aria-hidden="true"
                            />
                            <span className="truncate" title={p.account}>
                              {p.account}
                            </span>
                            <span className="tabular text-right">{formatCop(p.amount)}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </td>
                  <td
                    className={`tabular whitespace-nowrap px-3 py-3 text-right ${s.balance > 0 && s.status !== 'VOID' ? 'font-semibold text-warn' : 'text-muted'}`}
                  >
                    {s.status !== 'VOID' && s.balance > 0 ? formatCop(s.balance) : '—'}
                  </td>
                  <td className="px-3 py-3">
                    <span className={`badge ${STATUS_STYLE[s.status]}`}>{SALE_STATUS_LABELS[s.status]}</span>
                    {s.channel === 'MERCADO_LIBRE' && <span className="badge ml-1 bg-accent-soft text-accent">Mercado Libre</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {data && data.total > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3 text-sm">
          <p className="tabular text-muted" aria-live="polite">
            {formatInt(data.total)} {data.total === 1 ? 'venta' : 'ventas'}
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="btn btn-secondary !min-h-9 !px-2"
              onClick={() => setPage(page - 1)}
              disabled={page <= 1}
              aria-label="Página anterior"
            >
              <ChevronIcon direction="left" />
            </button>
            <span className="tabular min-w-16 text-center">
              {page} / {pages}
            </span>
            <button
              type="button"
              className="btn btn-secondary !min-h-9 !px-2"
              onClick={() => setPage(page + 1)}
              disabled={page >= pages}
              aria-label="Página siguiente"
            >
              <ChevronIcon direction="right" />
            </button>
          </div>
        </div>
      )}

      {selectedId && <SaleDetailDialog saleId={selectedId} onClose={() => setSelectedId(null)} />}
    </section>
  );
}
