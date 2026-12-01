import { useState } from 'react';
import { formatCop, type TransferRow } from '@maxi/shared';
import { LoadError } from '../../components/LoadError';
import { formatDateTime } from '../../lib/format';
import { accountLook } from './accountStyle';
import { defaultTransfersRange, formatDay, groupTransfersByDay } from './cashMath';
import { useCashTransfers, type ConfiguredOverview } from './cashQueries';

const plural = (n: number) => `${n} ${n === 1 ? 'traslado' : 'traslados'}`;

function AccountName({ account, kinds }: { account: TransferRow['from']; kinds: Map<string, string> }) {
  const look = accountLook({ name: account.name, kind: kinds.get(account.id) ?? 'DIGITAL' });
  return (
    <span className="inline-flex items-center gap-1.5 font-semibold">
      <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-md [&_svg]:h-3.5 [&_svg]:w-3.5 ${look.chip}`} aria-hidden="true">
        {look.icon}
      </span>
      {account.name}
    </span>
  );
}

function TransferItem({ t, kinds }: { t: TransferRow; kinds: Map<string, string> }) {
  const voided = t.voided !== null;
  return (
    <li className={`px-3 py-2.5 text-sm ${voided ? 'bg-surface-2/50' : ''}`}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <span className={`flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 ${voided ? 'opacity-60' : ''}`}>
          <AccountName account={t.from} kinds={kinds} />
          <span className="text-muted" aria-hidden="true">
            →
          </span>
          <span className="sr-only">a</span>
          <AccountName account={t.to} kinds={kinds} />
        </span>
        <span className={`tabular font-semibold ${voided ? 'text-muted line-through' : ''}`}>{formatCop(t.amount)}</span>
      </div>
      <p className="mt-0.5 text-xs text-muted">
        {t.note && <span className="text-text">{t.note} · </span>}
        Registró {t.createdBy} · {formatDateTime(t.createdAt)}
      </p>
      {t.voided && (
        <p className="mt-1 text-xs">
          <span className="badge mr-1.5 bg-danger-soft text-danger">Anulado</span>
          <span className="text-muted">
            {t.voided.by ?? 'Alguien'} · {formatDateTime(t.voided.at)}
            {t.voided.reason && ` · ${t.voided.reason}`}
          </span>
        </p>
      )}
    </li>
  );
}

/**
 * REGISTRO DE TRASLADOS (decisión del usuario 2026-12-01): cada traslado entre cuentas en una línea (origen → destino), por día y
 * del más reciente al más antiguo, con quién lo registró. Los anulados se ven tachados con el motivo; el total no los cuenta.
 */
export function CashTransfers({ overview }: { overview: ConfiguredOverview }) {
  const initial = defaultTransfersRange(overview.today, overview.openingDate);
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  const valid = from !== '' && to !== '' && from <= to;
  const query = useCashTransfers(from, to, valid);
  const kinds = new Map(overview.accounts.map((a) => [a.id, a.kind]));
  const changed = from !== initial.from || to !== initial.to;

  return (
    <section className="space-y-4" aria-labelledby="transfers-title" data-tour="cash-transfers">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 id="transfers-title" className="text-sm font-semibold uppercase tracking-wide text-muted">
            Traslados entre cuentas
          </h3>
          <p className="text-sm text-muted">Plata que pasó de una cuenta a otra. No cambia el total activo: solo dónde está la plata.</p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-sm">
            <span className="mb-1 block font-semibold">Desde</span>
            <input
              type="date"
              className="input !w-40"
              value={from}
              min={overview.openingDate}
              max={to || overview.today}
              onChange={(e) => setFrom(e.target.value)}
            />
          </label>
          <label className="text-sm">
            <span className="mb-1 block font-semibold">Hasta</span>
            <input
              type="date"
              className="input !w-40"
              value={to}
              min={from || overview.openingDate}
              max={overview.today}
              onChange={(e) => setTo(e.target.value)}
            />
          </label>
          {changed && (
            <button
              type="button"
              className="btn btn-ghost !min-h-10 text-sm"
              onClick={() => {
                setFrom(initial.from);
                setTo(initial.to);
              }}
            >
              Este mes
            </button>
          )}
        </div>
      </div>

      {!valid ? (
        <p className="rounded-lg bg-warn-soft px-3 py-2 text-sm text-warn">Elige las dos fechas, con «desde» antes de «hasta».</p>
      ) : query.isError ? (
        <LoadError what="los traslados" error={query.error} onRetry={() => void query.refetch()} />
      ) : query.isPending ? (
        <div className="skeleton h-32 w-full" />
      ) : query.data.items.length === 0 ? (
        <p className="rounded-xl bg-surface-2 px-4 py-4 text-center text-sm text-muted">No hubo traslados en estas fechas.</p>
      ) : (
        <>
          <p className="text-sm">
            <strong>{plural(query.data.total.count)}</strong> por <strong className="tabular">{formatCop(query.data.total.amount)}</strong>
            {query.data.items.length > query.data.total.count && (
              <span className="text-muted"> · {query.data.items.length - query.data.total.count} anulados (no cuentan)</span>
            )}
          </p>
          <div className="space-y-4">
            {groupTransfersByDay(query.data.items).map((group) => (
              <div key={group.day}>
                <h4 className="mb-1.5 text-sm font-semibold first-letter:uppercase">{formatDay(group.day)}</h4>
                <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line" aria-label={`Traslados del ${group.day}`}>
                  {group.items.map((t) => (
                    <TransferItem key={t.groupId} t={t} kinds={kinds} />
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
