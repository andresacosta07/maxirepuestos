import { formatCop } from '@maxi/shared';
import type { OutflowItem, OutflowSummary } from './cashMath';

const ClosingTag = () => <span className="badge ml-1.5 bg-warn-soft text-warn">al cerrar</span>;

function ItemText({ item }: { item: OutflowItem }) {
  return (
    <>
      {item.note ?? 'Sin detalle'} <span className="text-muted">· {item.account}</span>
      {item.planned && <ClosingTag />}
    </>
  );
}

/**
 * «Salidas del día» (decisión del usuario 2026-12-01): en qué salió la plata, agrupada por tipo (pagos de facturas como el arriendo
 * o los servicios, pago al mecánico, gastos, almuerzos…), con el detalle y la cuenta de cada una. Con el día abierto incluye lo que
 * hará el cierre, marcado «al cerrar»; los traslados entre cuentas no son salidas y el descuadre se ve en el cuadre.
 */
export function CashOutflows({ summary }: { summary: OutflowSummary }) {
  // Solo lo que aplica ese día: «almuerzo», «pago al mecánico», «devolución al cliente».
  const atClose = summary.groups
    .filter((g) => g.planned > 0)
    .map((g) => g.label.toLowerCase())
    .join(', ');
  return (
    <section className="space-y-3" aria-labelledby="out-title" data-tour="cash-outflows">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id="out-title" className="text-sm font-semibold uppercase tracking-wide text-muted">
          Salidas del día
        </h3>
        {summary.total > 0 && (
          <p className="text-sm text-muted">
            Total <strong className="tabular text-base text-text">{formatCop(summary.total)}</strong>
          </p>
        )}
      </div>

      {summary.groups.length === 0 ? (
        <p className="rounded-xl bg-surface-2 px-4 py-4 text-center text-sm text-muted">Este día no salió plata de las cuentas.</p>
      ) : (
        <ul className="divide-y divide-line rounded-xl border border-line" aria-label="Salidas del día por tipo">
          {summary.groups.map((group) => {
            const [single] = group.items;
            return (
              <li key={group.type} className="px-3 py-2 text-sm">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="min-w-0">
                    <span className="font-semibold">{group.label}</span>
                    {group.items.length > 1 && <span className="text-muted"> ({group.items.length})</span>}
                    {/* Con un solo movimiento el detalle va en la misma línea. */}
                    {group.items.length === 1 && single && (
                      <>
                        <span className="text-muted"> · </span>
                        <ItemText item={single} />
                      </>
                    )}
                  </p>
                  <strong className="tabular shrink-0">{formatCop(group.total)}</strong>
                </div>
                {group.items.length > 1 && (
                  <ul className="mt-1 space-y-0.5 border-l-2 border-line pl-3 text-xs">
                    {group.items.map((item, index) => (
                      <li key={index} className="flex items-baseline justify-between gap-3">
                        <span className="min-w-0">
                          <ItemText item={item} />
                        </span>
                        <span className="tabular shrink-0 text-muted">{formatCop(item.amount)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {summary.planned > 0 && (
        <p className="text-xs text-muted">
          Incluye {formatCop(summary.planned)} que salen al cerrar el día ({atClose}). Se ajusta si cambias las opciones de «Lo que el cierre hace solo».
        </p>
      )}
    </section>
  );
}
