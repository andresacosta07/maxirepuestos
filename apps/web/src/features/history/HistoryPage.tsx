import { useState, type ReactNode } from 'react';
import { usePageFor } from '../../lib/usePageFor';
import { MOVEMENT_TYPES, MOVEMENT_TYPE_LABELS, PRICE_SOURCES, PRICE_SOURCE_LABELS, type MovementType, type PriceSource } from '@maxi/shared';
import { ChevronIcon, SearchIcon } from '../../components/Icons';
import { Tabs } from '../../components/Tabs';
import { formatDateTime, formatInt } from '../../lib/format';
import { useGlobalMovements, useGlobalPriceHistory, type HistoryFilters } from '../../lib/queries';
import { useDebounced } from '../inventory/useDebounced';
import { PriceChange } from '../inventory/product/PriceChange';
import { ProductDialog } from '../inventory/product/ProductDialog';

type Kind = 'movements' | 'prices';

const TABS = [
  { id: 'movements', label: 'Movimientos de stock' },
  { id: 'prices', label: 'Cambios de precio' },
] as const;

interface Page {
  total: number;
  page: number;
  pageSize: number;
}

function Pager({ data, onPage }: { data: Page; onPage: (page: number) => void }) {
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

interface CellProps {
  brand: string | null;
  ref_: string | null;
  sku: string | null;
  position: string | null;
  side: string | null;
  onOpen: () => void;
}

function ProductCell({ brand, ref_, sku, position, side, onOpen }: CellProps) {
  const placement = [position && `Pos.: ${position}`, side && `Lado: ${side}`].filter(Boolean).join(' · ');
  return (
    <button type="button" onClick={onOpen} className="text-left hover:underline" aria-label={`Ver ${brand ?? ''} ${ref_ ?? ''}`}>
      <span className="font-semibold">
        {brand} <span className="text-muted">·</span> {ref_}
      </span>
      {placement && <span className="block text-xs">{placement}</span>}
      <span className="block font-mono text-xs text-muted">{sku}</span>
    </button>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="px-6 py-12 text-center text-sm text-muted">{text}</p>;
}

function Table({ head, children }: { head: ReactNode; children: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[760px] text-left text-sm">
        <thead className="text-xs uppercase tracking-wide text-muted">{head}</thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

const Th = ({ children, right }: { children: ReactNode; right?: boolean }) => (
  <th scope="col" className={`px-4 py-3 font-semibold ${right ? 'text-right' : ''}`}>
    {children}
  </th>
);

export function HistoryPage() {
  const [kind, setKind] = useState<Kind>('movements');
  const [search, setSearch] = useState('');
  const [type, setType] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);

  const q = useDebounced(search);
  const [page, setPage] = usePageFor(JSON.stringify([q, type, from, to, kind]));
  const filters: HistoryFilters = { q, kind: type, from, to, page };
  const invalidRange = from !== '' && to !== '' && from > to;
  const effective = invalidRange ? { ...filters, from: '', to: '' } : filters;

  const movements = useGlobalMovements(effective, kind === 'movements');
  const prices = useGlobalPriceHistory(effective, kind === 'prices');
  const active = kind === 'movements' ? movements : prices;

  // Cada pestaña tiene sus propios tipos: se limpia en el mismo clic (antes, un useEffect pedía primero un tipo que no existe).
  const changeKind = (next: Kind) => {
    setKind(next);
    setType('');
  };

  const hasFilters = search !== '' || type !== '' || from !== '' || to !== '';
  const clear = () => {
    setSearch('');
    setType('');
    setFrom('');
    setTo('');
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-semibold">Historial</h1>
        <p className="text-muted">Todo lo que ha pasado con el stock y con los precios, del más reciente al más antiguo.</p>
      </div>

      <div data-tour="history-tabs">
        <Tabs tabs={TABS} active={kind} onChange={(id) => changeKind(id as Kind)} label="Tipo de historial" idPrefix="history" />
      </div>

      <section className="card" aria-label="Historial" id={`history-panel-${kind}`} role="tabpanel" aria-labelledby={`history-tab-${kind}`}>
        <div className="flex flex-wrap items-end gap-3 border-b border-line p-4" data-tour="history-filters">
          <div className="relative min-w-60 flex-1">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted">
              <SearchIcon size={18} />
            </span>
            <label htmlFor="h-search" className="sr-only">
              Buscar producto
            </label>
            <input
              id="h-search"
              type="search"
              className="input !pl-10"
              placeholder="Producto: marca, referencia, vehículo…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              autoComplete="off"
            />
          </div>
          <div>
            <label htmlFor="h-type" className="mb-1 block text-xs text-muted">
              {kind === 'movements' ? 'Tipo de movimiento' : 'Origen del cambio'}
            </label>
            <select id="h-type" className="input w-auto min-w-44" value={type} onChange={(e) => setType(e.target.value)}>
              <option value="">Todos</option>
              {kind === 'movements'
                ? MOVEMENT_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {MOVEMENT_TYPE_LABELS[t]}
                    </option>
                  ))
                : PRICE_SOURCES.map((s) => (
                    <option key={s} value={s}>
                      {PRICE_SOURCE_LABELS[s]}
                    </option>
                  ))}
            </select>
          </div>
          <div>
            <label htmlFor="h-from" className="mb-1 block text-xs text-muted">
              Desde
            </label>
            <input id="h-from" type="date" className="input w-auto" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div>
            <label htmlFor="h-to" className="mb-1 block text-xs text-muted">
              Hasta
            </label>
            <input id="h-to" type="date" className="input w-auto" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
          </div>
          {hasFilters && (
            <button type="button" className="btn btn-ghost" onClick={clear}>
              Limpiar
            </button>
          )}
        </div>
        {invalidRange && (
          <p className="border-b border-line bg-warn-soft px-4 py-2 text-sm text-warn">La fecha «desde» es posterior a «hasta»: se ignoran las fechas.</p>
        )}

        <div aria-busy={active.isFetching}>
          {active.isPending && <div className="skeleton m-4 h-48" />}
          {active.isError && (
            <p role="alert" className="px-4 py-8 text-center text-sm text-danger">
              {active.error.message}
            </p>
          )}

          {kind === 'movements' && movements.data && (
            <>
              {movements.data.items.length === 0 ? (
                <Empty text="No hay movimientos con esos filtros." />
              ) : (
                <Table
                  head={
                    <tr>
                      <Th>Fecha</Th>
                      <Th>Producto</Th>
                      <Th>Tipo</Th>
                      <Th right>Cantidad</Th>
                      <Th right>Stock</Th>
                      <Th>Motivo</Th>
                      <Th>Usuario</Th>
                    </tr>
                  }
                >
                  {movements.data.items.map((m) => (
                    <tr key={m.id} className="border-t border-line align-top">
                      <td className="whitespace-nowrap px-4 py-3 text-muted">{formatDateTime(m.createdAt)}</td>
                      <td className="px-4 py-3">
                        <ProductCell brand={m.brand} ref_={m.ref} sku={m.sku} position={m.position} side={m.side} onOpen={() => setOpenId(m.productId)} />
                      </td>
                      <td className="px-4 py-3">{MOVEMENT_TYPE_LABELS[m.type as MovementType]}</td>
                      <td className={`tabular px-4 py-3 text-right font-semibold ${m.signedDelta < 0 ? 'text-danger' : 'text-ok'}`}>
                        {m.signedDelta > 0 ? '+' : '−'}
                        {formatInt(Math.abs(m.signedDelta))}
                      </td>
                      <td className="tabular whitespace-nowrap px-4 py-3 text-right text-muted">
                        {formatInt(m.stockBefore)} → {formatInt(m.stockAfter)}
                      </td>
                      <td className="max-w-[16rem] px-4 py-3">{m.reason}</td>
                      <td className="px-4 py-3 text-muted">{m.user}</td>
                    </tr>
                  ))}
                </Table>
              )}
              <Pager data={movements.data} onPage={setPage} />
            </>
          )}

          {kind === 'prices' && prices.data && (
            <>
              {prices.data.items.length === 0 ? (
                <Empty text="No hay cambios de precio con esos filtros." />
              ) : (
                <Table
                  head={
                    <tr>
                      <Th>Fecha</Th>
                      <Th>Producto</Th>
                      <Th>Origen</Th>
                      <Th right>Precio de venta</Th>
                      <Th>Usuario</Th>
                    </tr>
                  }
                >
                  {prices.data.items.map((entry) => (
                    <tr key={entry.id} className="border-t border-line align-top">
                      <td className="whitespace-nowrap px-4 py-3 text-muted">{formatDateTime(entry.createdAt)}</td>
                      <td className="px-4 py-3">
                        <ProductCell
                          brand={entry.product.brand}
                          ref_={entry.product.ref}
                          sku={entry.product.sku}
                          position={entry.product.position}
                          side={entry.product.side}
                          onOpen={() => setOpenId(entry.product.id)}
                        />
                      </td>
                      <td className="px-4 py-3">{PRICE_SOURCE_LABELS[entry.source as PriceSource]}</td>
                      <td className="px-4 py-3 text-right">
                        <PriceChange entry={entry} />
                      </td>
                      <td className="px-4 py-3 text-muted">{entry.user}</td>
                    </tr>
                  ))}
                </Table>
              )}
              <Pager data={prices.data} onPage={setPage} />
            </>
          )}
        </div>
      </section>

      {openId && <ProductDialog productId={openId} onClose={() => setOpenId(null)} />}
    </div>
  );
}
