import { formatCop, type SalesCollected } from '@maxi/shared';
import { formatInt, formatPct } from '../../lib/format';
import { accountLook } from '../cash/accountStyle';
import { longDate } from '../dashboard/dashboardMath';
import { reconciliationTerms } from './reconciliation';

const payments = (n: number) => `${formatInt(n)} ${n === 1 ? 'pago' : 'pagos'}`;

/**
 * «Cobrado» en «Ventas realizadas» (decisión del usuario 2026-12-01): cuánto entró a cada cuenta en el período, para comparar
 * fácil con el cierre de caja (la API usa la misma regla: pagos por el día en que se recibieron, Mercado Libre neto). Arriba,
 * el cuadre en una línea explica la diferencia con lo vendido (crédito, abonos de antes, anuladas, comisión).
 * Diseño: el TOTAL destacado arriba, una barra delgada con el reparto entre cuentas y un renglón compacto por cuenta que se
 * acomoda al ancho de la pantalla (se ve ordenado con 1 o con 6 cuentas).
 */
export function SalesCollectedSummary({ data, today, fetching }: { data: SalesCollected; today: string; fetching: boolean }) {
  const period =
    data.from === data.to ? (data.from === today ? `hoy · ${longDate(data.from)}` : longDate(data.from)) : `del ${longDate(data.from)} al ${longDate(data.to)}`;
  const total = data.total.net;
  const share = (net: number) => (total > 0 ? net / total : 0);
  const terms = reconciliationTerms(data.reconciliation);

  return (
    <div className={`space-y-3 border-b border-line p-4 transition-opacity ${fetching ? 'opacity-60' : ''}`} data-tour="sales-collected" aria-live="polite">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <div className="min-w-0">
          <h3 className="font-semibold">Cobrado {period}</h3>
          {/* El cuadre en una línea: de lo vendido a lo que entró a las cuentas (solo con lo que aplica en el período). */}
          <p className="mt-1 flex flex-wrap items-baseline gap-x-1.5 text-sm text-muted">
            {terms.length === 1 ? (
              <span>Todo lo vendido entró a las cuentas.</span>
            ) : (
              <>
                {terms.map((t) => (
                  <span key={t.label} className="whitespace-nowrap">
                    {t.sign && <span className="font-semibold">{t.sign} </span>}
                    {t.label} <span className="tabular font-medium text-text">{formatCop(t.amount)}</span>
                  </span>
                ))}
                <span className="whitespace-nowrap">
                  = entró a las cuentas <span className="tabular font-semibold text-text">{formatCop(total)}</span>
                </span>
              </>
            )}
          </p>
        </div>
        <div className="text-right">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">Total cobrado</p>
          <p className="text-2xl font-semibold leading-tight">{formatCop(total)}</p>
          <p className="text-xs text-muted">{payments(data.total.payments)}</p>
        </div>
      </div>

      {data.accounts.length === 0 ? (
        <p className="rounded-lg bg-surface-2 px-3 py-4 text-center text-sm text-muted">No se recibieron pagos en este período.</p>
      ) : (
        <>
          {/* Reparto entre cuentas: una barra delgada; los nombres y valores están en los renglones de abajo. */}
          <div
            className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full bg-surface-2"
            role="img"
            aria-label={`Reparto de lo cobrado: ${data.accounts.map((a) => `${a.name} ${formatPct(share(a.net))}`).join(', ')}`}
          >
            {data.accounts.map((a) => (
              <span
                key={a.accountId}
                className="h-full min-w-1 first:rounded-l-full last:rounded-r-full"
                style={{ flexGrow: Math.max(a.net, 0), flexBasis: 0, background: accountLook(a).fill }}
                title={`${a.name}: ${formatCop(a.net)} (${formatPct(share(a.net))})`}
              />
            ))}
          </div>

          <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {data.accounts.map((a) => {
              const look = accountLook(a);
              return (
                <li key={a.accountId} className="flex items-center gap-3 rounded-xl border border-line bg-surface-2/40 px-3 py-2">
                  <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${look.chip}`} aria-hidden="true">
                    {look.icon}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium" title={a.name}>
                      {a.name}
                    </span>
                    <span className="block text-xs text-muted">
                      {payments(a.payments)} · {formatPct(share(a.net))}
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="tabular block font-semibold">{formatCop(a.net)}</span>
                    {a.fee > 0 && <span className="block text-xs text-muted">comisión {formatCop(a.fee)}</span>}
                  </span>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
