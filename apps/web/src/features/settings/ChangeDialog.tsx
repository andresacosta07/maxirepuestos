import { PriceChangeTable, productName } from './PriceChangeTable';
import { useEffect, useState, type ReactNode } from 'react';
import type { RuleChange } from '@maxi/shared';
import { Dialog } from '../../components/Dialog';
import { useToast } from '../../components/Toast';
import { formatInt } from '../../lib/format';
import { useApplyRule, usePreviewRule } from '../../lib/queries';

interface Props {
  title: string;
  onClose: () => void;
  /** The fields to edit. Omit it to go straight to the preview (e.g. "recalculate everything"). */
  form?: ReactNode;
  /** The change the form describes (null = the form is not valid yet). */
  change: RuleChange | null;
  /** True when the form has not been modified (nothing to review). */
  unchanged?: boolean;
  /** Explains what the change does to the products that are not touched. */
  note?: string;
}

/** Two steps for any configuration change: edit -> "what would change?" (preview) -> apply. */
export function ChangeDialog({ title, onClose, form, change, unchanged, note }: Props) {
  const [step, setStep] = useState<'edit' | 'preview'>(form ? 'edit' : 'preview');
  const preview = usePreviewRule();
  const apply = useApplyRule();
  const toast = useToast();
  const p = preview.data;

  // Without a form there is nothing to edit: show the preview right away.
  useEffect(() => {
    if (!form && change) preview.mutate(change);
    // Only when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function review() {
    if (!change) return;
    preview.mutate(change, { onSuccess: () => setStep('preview') });
  }

  function confirm() {
    if (!change || !p) return;
    apply.mutate(
      { ...change, expectedHash: p.hash },
      {
        onSuccess: (result) => {
          toast('success', `Guardado: ${formatInt(result.productsRecalculated)} productos recalculados, ${formatInt(result.pricesChanged)} con precio nuevo.`);
          onClose();
        },
      },
    );
  }

  const footer =
    step === 'edit' ? (
      <>
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          Cancelar
        </button>
        <button type="button" className="btn btn-primary" onClick={review} disabled={!change || unchanged || preview.isPending}>
          {preview.isPending ? 'Calculando…' : 'Ver qué cambiaría'}
        </button>
      </>
    ) : (
      <>
        {form && (
          <button type="button" className="btn btn-ghost" onClick={() => setStep('edit')} disabled={apply.isPending}>
            Volver
          </button>
        )}
        <button type="button" className="btn btn-primary" onClick={confirm} disabled={apply.isPending || !p || p.skippedCount > 0}>
          {apply.isPending ? 'Aplicando…' : 'Aplicar cambios'}
        </button>
      </>
    );

  return (
    <Dialog title={title} onClose={onClose} footer={footer}>
      {step === 'edit' ? (
        <div className="space-y-4">
          {form}
          {preview.isError && (
            <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
              {preview.error.message}
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-4" aria-live="polite">
          {preview.isPending && <div className="skeleton h-32 w-full" />}
          {preview.isError && (
            <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
              {preview.error.message}
            </p>
          )}
          {p && (
            <>
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-xl bg-accent-soft px-4 py-3 text-accent">
                  <p className="tabular text-2xl font-semibold">{formatInt(p.affectedCount)}</p>
                  <p className="text-sm">productos se recalculan</p>
                </div>
                <div className="rounded-xl bg-warn-soft px-4 py-3 text-warn">
                  <p className="tabular text-2xl font-semibold">{formatInt(p.priceChangedCount)}</p>
                  <p className="text-sm">cambian de precio</p>
                </div>
                <div className="rounded-xl bg-surface-2 px-4 py-3">
                  <p className="tabular text-2xl font-semibold">{formatInt(p.unaffectedCount)}</p>
                  <p className="text-sm text-muted">no cambian</p>
                </div>
              </div>
              {note && <p className="text-sm text-muted">{note}</p>}

              {p.sample.length > 0 && <PriceChangeTable rows={p.sample} total={p.priceChangedCount} />}
              {p.priceChangedCount === 0 && <p className="text-sm text-muted">Ningún precio cambia con este ajuste.</p>}
              {p.skippedCount > 0 && (
                <p className="rounded-lg bg-warn-soft px-3 py-2 text-sm text-warn">
                  {p.skippedCount} producto(s) no se pueden recalcular (ej. {p.skipped[0] ? productName(p.skipped[0]) : ''}: {p.skipped[0]?.reason}). Corrígelos
                  primero (suelen faltar el precio bruto).
                </p>
              )}
            </>
          )}
          {apply.isError && (
            <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
              {apply.error.message}
            </p>
          )}
        </div>
      )}
    </Dialog>
  );
}
