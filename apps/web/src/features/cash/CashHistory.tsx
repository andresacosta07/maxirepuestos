import { formatCop } from '@maxi/shared';
import { LoadError } from '../../components/LoadError';
import { dash, formatDateTime } from '../../lib/format';
import { Difference } from './CashCount';
import { formatDay } from './cashMath';
import { useCashCloses, type ConfiguredOverview } from './cashQueries';

/** Closed days and the descuadre acumulado (every difference found when counting, with its day and account). */
export function CashHistory({ overview, onOpenDay }: { overview: ConfiguredOverview; onOpenDay: (day: string) => void }) {
  const closes = useCashCloses();

  return (
    <div className="space-y-6">
      <section className="space-y-3" aria-labelledby="disc-title">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h3 id="disc-title" className="text-sm font-semibold uppercase tracking-wide text-muted">
            Descuadre acumulado
          </h3>
          <p className="text-sm">
            Llevas: <Difference value={overview.discrepancyTotal} />
          </p>
        </div>
        <p className="text-sm text-muted">
          Cada vez que lo contado no coincide con lo esperado, la diferencia queda aquí. Los saldos del sistema ya son lo contado, así que el efectivo y las
          cuentas cuadran. Si después aparece la causa, compénsala con «Ajustar descuadre» en el día correspondiente.
        </p>
        {overview.recentDiscrepancies.length === 0 ? (
          <p className="rounded-xl bg-surface-2 px-4 py-4 text-center text-sm text-muted">Sin descuadres hasta ahora.</p>
        ) : (
          <ul className="divide-y divide-line rounded-xl border border-line">
            {overview.recentDiscrepancies.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                <span>
                  <button type="button" className="font-semibold underline-offset-2 hover:underline" onClick={() => onOpenDay(d.day)}>
                    {d.day}
                  </button>
                  <span className="text-muted">
                    {' '}
                    · {d.accountName} · {d.source === 'CLOSE' ? 'del cierre' : dash(d.note)}
                  </span>
                </span>
                <Difference value={d.amount} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3" aria-labelledby="closes-title">
        <h3 id="closes-title" className="text-sm font-semibold uppercase tracking-wide text-muted">
          Días cerrados
        </h3>
        {closes.isError ? (
          <LoadError what="los días cerrados" error={closes.error} onRetry={() => void closes.refetch()} />
        ) : closes.isPending ? (
          <div className="skeleton h-32 w-full" />
        ) : closes.data?.length === 0 ? (
          <p className="rounded-xl bg-surface-2 px-4 py-4 text-center text-sm text-muted">Todavía no hay días cerrados.</p>
        ) : (
          <div className="card overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <caption className="sr-only">Días cerrados</caption>
              <thead className="text-xs uppercase tracking-wide text-muted">
                <tr>
                  {['Día', 'Cerrado', 'Total activo', 'Descuadre'].map((h, i) => (
                    <th key={h} scope="col" className={`px-3 py-3 font-semibold ${i === 2 ? 'text-right' : ''}`}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {closes.data?.map((c) => (
                  <tr key={c.day} onClick={() => onOpenDay(c.day)} className="cursor-pointer border-t border-line transition-colors hover:bg-accent-soft">
                    <td className="whitespace-nowrap px-3 py-3 font-semibold first-letter:uppercase">
                      <button
                        type="button"
                        className="text-left first-letter:uppercase"
                        onClick={() => onOpenDay(c.day)}
                        aria-label={`Ver el cierre del ${c.day}`}
                      >
                        {formatDay(c.day)}
                      </button>
                      {c.reopenCount > 0 && <span className="badge ml-2 bg-surface-2 text-muted">Reabierto {c.reopenCount}×</span>}
                    </td>
                    <td className="px-3 py-3 text-muted">
                      {c.closedAt ? formatDateTime(c.closedAt) : '—'}
                      {c.closedBy && ` · ${c.closedBy}`}
                    </td>
                    <td className="tabular px-3 py-3 text-right font-semibold">{formatCop(c.totalAsset)}</td>
                    <td className="px-3 py-3">
                      <Difference value={c.discrepancy} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
