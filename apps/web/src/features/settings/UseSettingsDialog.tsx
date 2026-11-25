import { PriceChangeTable, productName } from './PriceChangeTable';
import { useState } from 'react';
import { Dialog } from '../../components/Dialog';
import { useToast } from '../../components/Toast';
import { formatInt } from '../../lib/format';
import { useApplyUseSettings, useCatalogs, usePreviewUseSettings } from '../../lib/queries';

/** Makes products with their own values follow the settings again (all of them, or one category). */
export function UseSettingsDialog({ onClose }: { onClose: () => void }) {
  const [categoryId, setCategoryId] = useState('');
  const catalogs = useCatalogs();
  const preview = usePreviewUseSettings();
  const apply = useApplyUseSettings();
  const toast = useToast();
  const p = preview.data;

  function confirm() {
    if (!p) return;
    apply.mutate(
      { categoryId, expectedHash: p.hash },
      {
        onSuccess: (result) => {
          toast(
            'success',
            `Listo: ${formatInt(result.updatedCount)} productos ahora siguen la configuración (${formatInt(result.priceChangedCount)} con precio nuevo).`,
          );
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
      {p ? (
        <button type="button" className="btn btn-primary" onClick={confirm} disabled={apply.isPending || p.matchedCount === 0 || p.skippedCount > 0}>
          {apply.isPending ? 'Aplicando…' : 'Aplicar cambios'}
        </button>
      ) : (
        <button type="button" className="btn btn-primary" onClick={() => preview.mutate(categoryId)} disabled={preview.isPending}>
          {preview.isPending ? 'Calculando…' : 'Ver qué cambiaría'}
        </button>
      )}
    </>
  );

  return (
    <Dialog title="Usar la configuración en los productos" onClose={onClose} footer={footer}>
      <div className="space-y-4">
        <p className="text-sm text-muted">
          Los productos con utilidad propia (por ejemplo los que vienen del Excel con su utilidad por fila) no siguen la utilidad de su categoría ni la general.
          Aquí puedes hacer que <strong className="text-text">dejen su utilidad propia y sigan la configuración</strong> (la de su categoría o la general). Sus
          precios se recalcularán.
        </p>
        <div className="max-w-sm">
          <label htmlFor="use-cat" className="mb-1 block text-sm font-semibold">
            ¿A cuáles productos?
          </label>
          <select
            id="use-cat"
            className="input"
            value={categoryId}
            onChange={(e) => {
              setCategoryId(e.target.value);
              preview.reset();
            }}
          >
            <option value="">Todos los que tienen utilidad propia</option>
            {catalogs.data?.categories
              .filter((c) => c.isActive)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  Solo de la categoría {c.name}
                </option>
              ))}
          </select>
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
                <p className="tabular text-2xl font-semibold">{formatInt(p.matchedCount)}</p>
                <p className="text-sm">productos pasan a seguir la configuración</p>
              </div>
              <div className="rounded-xl bg-warn-soft px-4 py-3 text-warn">
                <p className="tabular text-2xl font-semibold">{formatInt(p.priceChangedCount)}</p>
                <p className="text-sm">cambian de precio</p>
              </div>
            </div>
            {p.sample.length > 0 && <PriceChangeTable rows={p.sample} total={p.priceChangedCount} />}
            {p.skippedCount > 0 && (
              <p className="rounded-lg bg-warn-soft px-3 py-2 text-sm text-warn">
                {p.skippedCount} producto(s) no se pueden recalcular (ej. {p.skipped[0] ? productName(p.skipped[0]) : ''}: {p.skipped[0]?.reason}). Corrígelos
                primero.
              </p>
            )}
            {p.matchedCount === 0 && <p className="text-sm text-muted">No hay productos con utilidad propia en esa selección.</p>}
            {apply.isError && (
              <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
                {apply.error.message}
              </p>
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}
