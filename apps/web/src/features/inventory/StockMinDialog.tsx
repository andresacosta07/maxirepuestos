import { useState } from 'react';
import { Dialog } from '../../components/Dialog';
import { useToast } from '../../components/Toast';
import { formatInt } from '../../lib/format';
import { useApplyStockMin, usePreviewStockMin, type ProductFilters } from '../../lib/queries';

const MAX_STOCK_MIN = 1_000_000;

interface Props {
  /** The search and filters on screen when the dialog was opened: the change applies to exactly those products. */
  filters: ProductFilters;
  hasFilters: boolean;
  /** How many products the list shows with those filters (undefined while it loads). */
  visibleCount: number | undefined;
  onClose: () => void;
}

/** Changes the minimum stock of every product on screen. Shows how many change (and whose target goes up) before saving. */
export function StockMinDialog({ filters, hasFilters, visibleCount, onClose }: Props) {
  const [value, setValue] = useState('');
  const preview = usePreviewStockMin();
  const apply = useApplyStockMin();
  const toast = useToast();

  const stockMin = value === '' ? null : Number(value);
  const valid = stockMin !== null && Number.isInteger(stockMin) && stockMin >= 0 && stockMin <= MAX_STOCK_MIN;
  const p = preview.data;

  function onChange(next: string) {
    setValue(next.replace(/\D/g, '').slice(0, 7));
    preview.reset();
    apply.reset();
  }

  function confirm() {
    if (!valid || !p) return;
    apply.mutate(
      { filters, stockMin },
      {
        onSuccess: (result) => {
          const raised = result.targetRaisedCount > 0 ? ` A ${formatInt(result.targetRaisedCount)} también se les subió el stock objetivo.` : '';
          toast('success', `Listo: ${formatInt(result.count)} productos quedaron con stock mínimo ${formatInt(stockMin)}.${raised}`);
          onClose();
        },
      },
    );
  }

  const footer = (
    <>
      <button type="button" className="btn btn-ghost" onClick={onClose} disabled={apply.isPending}>
        Cancelar
      </button>
      {hasFilters &&
        (p ? (
          <button type="button" className="btn btn-primary" onClick={confirm} disabled={apply.isPending || p.count === 0}>
            {apply.isPending ? 'Guardando…' : `Confirmar y guardar (${formatInt(p.count)})`}
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => valid && preview.mutate({ filters, stockMin })}
            disabled={!valid || preview.isPending}
          >
            {preview.isPending ? 'Calculando…' : 'Ver a cuántos afecta'}
          </button>
        ))}
    </>
  );

  return (
    <Dialog title="Cambiar stock mínimo" onClose={onClose} footer={footer}>
      {!hasFilters ? (
        <div className="space-y-2 text-sm">
          <p>Este cambio se aplica a los productos que estás viendo, así que primero busca o filtra los que quieres cambiar.</p>
          <p className="text-muted">
            Por ejemplo: elige una categoría, una marca o un proveedor, y vuelve a abrir esta opción desde el botón ⋯. Así nunca se cambia todo el inventario
            por accidente.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-muted">
            Se aplica a los <strong className="text-text">{visibleCount === undefined ? '…' : formatInt(visibleCount)} productos</strong> que estás viendo con
            tu búsqueda y filtros. Cuando el stock quede por debajo de este mínimo, el producto aparecerá como «Stock bajo» y se sugerirá en «Por pedir».
          </p>
          <div className="max-w-48">
            <label htmlFor="bulk-stock-min" className="mb-1 block text-sm font-semibold">
              Nuevo stock mínimo
            </label>
            <input
              id="bulk-stock-min"
              className="input tabular"
              inputMode="numeric"
              autoComplete="off"
              placeholder="Ej. 2"
              value={value}
              onChange={(e) => onChange(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && valid && !p && preview.mutate({ filters, stockMin })}
              autoFocus
            />
          </div>

          {preview.isError && (
            <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
              {preview.error.message}
            </p>
          )}

          {p && (
            <div className="space-y-3" aria-live="polite">
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl bg-accent-soft px-4 py-3 text-accent">
                  <p className="tabular text-2xl font-semibold">{formatInt(p.count)}</p>
                  <p className="text-sm">quedan con mínimo {formatInt(stockMin ?? 0)}</p>
                </div>
                <div className="rounded-xl bg-warn-soft px-4 py-3 text-warn">
                  <p className="tabular text-2xl font-semibold">{formatInt(p.targetRaisedCount)}</p>
                  <p className="text-sm">también suben su stock objetivo a {formatInt(stockMin ?? 0)}</p>
                </div>
              </div>
              {p.targetRaisedCount > 0 && (
                <p className="text-sm text-muted">El stock objetivo nunca puede ser menor que el mínimo, por eso esos productos lo suben al mismo valor.</p>
              )}
              {p.count === 0 && <p className="text-sm text-muted">No hay productos con esa búsqueda y filtros.</p>}
              {apply.isError && (
                <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
                  {apply.error.message}
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </Dialog>
  );
}
