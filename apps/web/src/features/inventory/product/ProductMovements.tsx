import { MOVEMENT_TYPE_LABELS } from '@maxi/shared';
import { formatDateTime, formatInt } from '../../../lib/format';
import { useMovements } from '../../../lib/queries';
import type { ProductDetail } from '../../../lib/types';
import { MovementForm } from '../MovementForm';
import { StockBadge } from '../StockBadge';
import { ProductLots } from './ProductLots';

function History({ productId }: { productId: string }) {
  const { data, isLoading, isError } = useMovements(productId);
  if (isLoading) return <div className="skeleton h-40 w-full" />;
  if (isError || !data) return <p className="text-sm text-danger">No se pudo cargar el historial.</p>;
  if (data.items.length === 0) return <p className="text-sm text-muted">Aún no hay movimientos.</p>;

  return (
    <ol className="space-y-2">
      {data.items.map((m) => (
        <li key={m.id} className="flex items-start justify-between gap-3 rounded-xl border border-line px-3 py-2">
          <div className="min-w-0">
            <p className="text-sm font-semibold">{MOVEMENT_TYPE_LABELS[m.type]}</p>
            <p className="truncate text-xs text-muted">{m.reason}</p>
            <p className="text-xs text-muted">{formatDateTime(m.createdAt)}</p>
          </div>
          <div className="shrink-0 text-right">
            <p className={`tabular text-sm font-semibold ${m.signedDelta < 0 ? 'text-danger' : 'text-ok'}`}>
              {m.signedDelta > 0 ? '+' : '−'}
              {formatInt(Math.abs(m.signedDelta))}
            </p>
            <p className="tabular text-xs text-muted">
              {formatInt(m.stockBefore)} → {formatInt(m.stockAfter)}
            </p>
          </div>
        </li>
      ))}
    </ol>
  );
}

/** Register entries/exits (left) and see the product's latest movements (right). */
export function ProductMovements({ p }: { p: ProductDetail }) {
  return (
    <div className="grid gap-8 lg:grid-cols-2">
      <section>
        <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted">Registrar movimiento</h3>
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <p className="tabular text-2xl font-semibold">{formatInt(p.stockOnHand)}</p>
          <StockBadge status={p.stockStatus} shortfall={p.shortfall} onOrder={p.onOrder} />
        </div>
        <MovementForm
          productId={p.id}
          currentStock={p.stockOnHand}
          arrival={{
            supplierId: p.supplier?.id ?? null,
            categoryId: p.category.id,
            ownMarginPct: p.ownMarginPct,
            currentCostGross: p.costGross,
            salePrice: p.salePrice,
            stockOnHand: p.stockOnHand,
          }}
        />
      </section>
      <section className="space-y-6">
        <div>
          <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted">Lotes (costo de cada llegada)</h3>
          <ProductLots productId={p.id} />
        </div>
        <div>
          <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted">Últimos movimientos</h3>
          <History productId={p.id} />
        </div>
      </section>
    </div>
  );
}
