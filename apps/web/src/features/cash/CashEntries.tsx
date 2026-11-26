import { useState } from 'react';
import { CASH_ENTRY_LABELS, formatCop } from '@maxi/shared';
import { useToast } from '../../components/Toast';
import { dash } from '../../lib/format';
import { useCashActions, type DayEntry } from './cashQueries';

interface Props {
  entries: DayEntry[];
  /** Un día abierto deja al administrador anular los movimientos escritos a mano. */
  editable: boolean;
}

/** Los movimientos del día: los escritos a mano (se anulan mientras el día está abierto), los pagos de facturas, los del cierre de mes y los del cierre. */
export function CashEntries({ entries, editable }: Props) {
  const { voidEntry } = useCashActions();
  const toast = useToast();
  const [voiding, setVoiding] = useState<string | null>(null);
  const [reason, setReason] = useState('');

  if (entries.length === 0) return <p className="rounded-xl bg-surface-2 px-4 py-4 text-center text-sm text-muted">Aún no hay movimientos este día.</p>;

  return (
    <ul className="divide-y divide-line rounded-xl border border-line" aria-label="Movimientos del día">
      {entries.map((e) => (
        <li key={e.id} className="px-3 py-2 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="min-w-0">
              <span className="badge mr-2 bg-accent-soft text-accent">{CASH_ENTRY_LABELS[e.type]}</span>
              <strong>{e.accountName}</strong>
              <span className="text-muted"> · {dash(e.note)}</span>
              {e.source === 'CLOSE' && <span className="ml-2 text-xs text-muted">(hecho al cerrar)</span>}
              {e.source === 'MONTH' && <span className="ml-2 text-xs text-muted">(pago del cierre de mes)</span>}
              {e.type === 'BILL_PAYMENT' && <span className="ml-2 text-xs text-muted">(se anula en Cuentas por pagar)</span>}
            </span>
            <span className="flex items-center gap-3">
              <span className={`tabular font-semibold ${e.amount < 0 ? 'text-danger' : 'text-ok'}`}>{formatCop(e.amount)}</span>
              {editable && e.source === 'MANUAL' && e.type !== 'BILL_PAYMENT' && (
                <button type="button" className="btn btn-ghost !min-h-8 !px-2 text-xs text-danger" onClick={() => setVoiding(voiding === e.id ? null : e.id)}>
                  Anular
                </button>
              )}
            </span>
          </div>
          {voiding === e.id && (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <label htmlFor={`void-${e.id}`} className="sr-only">
                Motivo de la anulación
              </label>
              <input
                id={`void-${e.id}`}
                className="input max-w-xs"
                placeholder="Motivo"
                value={reason}
                maxLength={200}
                onChange={(ev) => setReason(ev.target.value)}
                data-autofocus
              />
              <button
                type="button"
                className="btn btn-secondary !border-danger !text-danger"
                disabled={reason.trim().length < 3 || voidEntry.isPending}
                onClick={() =>
                  voidEntry.mutate(
                    { id: e.id, reason: reason.trim() },
                    {
                      onSuccess: () => {
                        toast('success', 'Movimiento anulado');
                        setVoiding(null);
                        setReason('');
                      },
                    },
                  )
                }
              >
                Confirmar anulación
              </button>
              {voidEntry.isError && <span className="text-xs font-medium text-danger">{voidEntry.error.message}</span>}
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
