import { useState } from 'react';
import { PAYABLE_KIND_LABELS, dueState, formatCop, type DueState } from '@maxi/shared';
import { PlusIcon } from '../../components/Icons';
import { TabPanel, Tabs } from '../../components/Tabs';
import { dash } from '../../lib/format';
import { PayDialog, PayableDetailDialog, PayableFormDialog } from './PayableDialogs';
import { RecurringTab } from './RecurringTab';
import { usePayables, type PayableItem, type PayablesList } from './payablesQueries';

const TABS = [
  { id: 'open', label: 'Por pagar' },
  { id: 'paid', label: 'Pagadas' },
  { id: 'recurring', label: 'Facturas fijas' },
] as const;

const DUE_STYLE: Record<DueState, string> = {
  OVERDUE: 'bg-danger-soft text-danger',
  SOON: 'bg-warn-soft text-warn',
  LATER: 'bg-surface-2 text-muted',
  NONE: 'bg-surface-2 text-muted',
};

function dueText(bill: PayableItem, today: string): string {
  if (!bill.dueDate) return 'Sin fecha límite';
  const days = bill.daysToDue ?? 0;
  if (bill.status !== 'OPEN') return bill.dueDate;
  if (days < 0) return `Vencida hace ${-days} ${days === -1 ? 'día' : 'días'}`;
  if (days === 0) return 'Vence hoy';
  return `Vence en ${days} ${days === 1 ? 'día' : 'días'} · ${bill.dueDate}${bill.dueDate < today ? '' : ''}`;
}

function Stat({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: 'danger' | 'warn' }) {
  return (
    <div className="card p-4">
      <p className="text-sm text-muted">{label}</p>
      <p className={`tabular text-xl font-semibold ${tone === 'danger' ? 'text-danger' : tone === 'warn' ? 'text-warn' : ''}`}>{value}</p>
      {hint && <p className="text-xs text-muted">{hint}</p>}
    </div>
  );
}

function Summary({ data }: { data: PayablesList }) {
  const s = data.summary;
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5" data-tour="payables-summary">
      <Stat
        label="Disponible hoy"
        value={s.available === null ? '—' : formatCop(s.available)}
        hint={s.available === null ? 'Escribe los saldos iniciales en Cierre de caja' : 'Efectivo + cuentas, según el sistema'}
      />
      <Stat label="Por pagar" value={formatCop(s.openTotal)} hint={`${s.openCount} ${s.openCount === 1 ? 'factura' : 'facturas'}`} />
      <Stat label="Vencido" value={formatCop(s.overdueTotal)} tone={s.overdueTotal > 0 ? 'danger' : undefined} hint="Ya pasó su fecha límite" />
      <Stat label="Vence esta semana" value={formatCop(s.soonTotal)} tone={s.soonTotal > 0 ? 'warn' : undefined} hint="En los próximos 7 días" />
      <Stat label="Costo de lo vendido este mes" value={formatCop(s.soldCostThisMonth)} hint="La plata para pagar facturas de proveedores" />
    </div>
  );
}

function Reach({ bill }: { bill: PayableItem }) {
  if (bill.status !== 'OPEN' || !bill.reach) return <span className="text-muted">—</span>;
  return bill.reach.covered ? (
    <span className="badge bg-ok-soft text-ok">Alcanza</span>
  ) : (
    <span className="badge bg-surface-2 text-muted">Faltan {formatCop(bill.reach.shortfall)}</span>
  );
}

/** Cuentas por pagar: what the shop owes, when, and what the money it holds reaches to pay (earliest deadline first). */
export function PayablesPage() {
  const [tab, setTab] = useState<'open' | 'paid' | 'recurring'>('open');
  const list = usePayables(tab === 'paid' ? 'PAID' : 'OPEN');
  const [creating, setCreating] = useState(false);
  const [paying, setPaying] = useState<PayableItem | null>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const data = list.data;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold">Cuentas por pagar</h1>
          <p className="text-muted">Facturas, arriendo y servicios. Págalas cuando haya capacidad y mira a cuáles alcanza la plata.</p>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
          <PlusIcon size={18} /> Nueva factura
        </button>
      </div>

      {data && <Summary data={data} />}

      <div data-tour="payables-tabs">
        <Tabs tabs={TABS} active={tab} onChange={(id) => setTab(id as typeof tab)} label="Secciones de cuentas por pagar" idPrefix="payables" />
      </div>

      <TabPanel idPrefix="payables" active={tab}>
        {tab === 'recurring' ? (
          <RecurringTab />
        ) : (
          <section className="card" aria-label="Facturas">
            {list.isError && (
              <p role="alert" className="px-4 py-6 text-center text-sm text-danger">
                {list.error.message}
              </p>
            )}
            {list.isPending && <div className="skeleton m-4 h-40" />}
            {data && data.items.length === 0 && (
              <p className="px-6 py-14 text-center text-muted">{tab === 'open' ? 'No hay facturas por pagar.' : 'Aún no hay facturas pagadas.'}</p>
            )}
            {data && data.items.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[860px] text-left text-sm">
                  <caption className="sr-only">Facturas</caption>
                  <thead className="text-xs uppercase tracking-wide text-muted">
                    <tr>
                      {['Factura', 'Fecha límite', 'Valor', 'Falta', tab === 'open' ? '¿Alcanza?' : 'Estado', ''].map((h, i) => (
                        <th key={h || 'acc'} scope="col" className={`px-3 py-3 font-semibold ${i === 2 || i === 3 ? 'text-right' : ''}`}>
                          {h || <span className="sr-only">Acciones</span>}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {data.items.map((b) => (
                      <tr key={b.id} className="border-t border-line">
                        <td className="px-3 py-3">
                          <button type="button" className="text-left" onClick={() => setDetail(b.id)} aria-label={`Ver ${b.description}`}>
                            <span className="block font-semibold">{b.description}</span>
                            <span className="block text-xs text-muted">
                              {PAYABLE_KIND_LABELS[b.kind]}
                              {b.supplier && ` · ${b.supplier.name}`}
                              {b.reference && ` · ${b.reference}`}
                            </span>
                          </button>
                        </td>
                        <td className="px-3 py-3">
                          <span className={`badge ${DUE_STYLE[dueState(b.dueDate, data.today)]}`}>{dueText(b, data.today)}</span>
                        </td>
                        <td className="tabular px-3 py-3 text-right">{formatCop(b.amount)}</td>
                        <td className="tabular px-3 py-3 text-right font-semibold">{b.balance > 0 ? formatCop(b.balance) : '—'}</td>
                        <td className="px-3 py-3">{tab === 'open' ? <Reach bill={b} /> : <span className="text-muted">{dash(b.dueDate)}</span>}</td>
                        <td className="px-3 py-3">
                          <div className="flex justify-end gap-1">
                            {b.status === 'OPEN' && (
                              <button type="button" className="btn btn-primary !min-h-8 !px-3 text-sm" onClick={() => setPaying(b)}>
                                Pagar
                              </button>
                            )}
                            <button type="button" className="btn btn-ghost !min-h-8 !px-3 text-sm" onClick={() => setDetail(b.id)}>
                              Ver
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {data && tab === 'open' && data.summary.available !== null && data.items.length > 0 && (
              <p className="border-t border-line px-4 py-2 text-xs text-muted">
                «Alcanza» usa la plata disponible hoy, pagando primero lo que vence antes. Si una factura no cabe, las siguientes tampoco se adelantan.
              </p>
            )}
          </section>
        )}
      </TabPanel>

      {creating && <PayableFormDialog onClose={() => setCreating(false)} />}
      {paying && data && <PayDialog bill={paying} accounts={data.accounts} today={data.today} onClose={() => setPaying(null)} />}
      {detail && <PayableDetailDialog id={detail} onClose={() => setDetail(null)} />}
    </div>
  );
}
