import { useMemo, useState, type ReactNode } from 'react';
import { formatCop } from '@maxi/shared';
import { CashIcon, ChevronIcon, CreditIcon, TagIcon, WrenchIcon } from '../../components/Icons';
import { useToast } from '../../components/Toast';
import { CashCount, Difference } from './CashCount';
import { CashEntries } from './CashEntries';
import { CashEntryDialog, type EntryKind } from './CashEntryDialog';
import { CashOutflows } from './CashOutflows';
import { autoOutByAccount, buildCountRows, followingDay, formatDay, outflowsByType, plannedClosingEntries, previousDay } from './cashMath';
import { useCashActions, useCashDay, useRefreshCash, type ConfiguredOverview, type DayView } from './cashQueries';

type Tone = 'accent' | 'ok' | 'warn' | 'mechanic' | 'neutral';
const TONES: Record<Tone, { chip: string; edge: string }> = {
  accent: { chip: 'bg-accent-soft text-accent', edge: 'border-l-[var(--color-accent)]' },
  ok: { chip: 'bg-ok-soft text-ok', edge: 'border-l-[var(--color-ok)]' },
  warn: { chip: 'bg-warn-soft text-warn', edge: 'border-l-[var(--color-warn)]' },
  mechanic: { chip: 'bg-[#7c3aed1a] text-[#6d28d9] dark:text-[#a78bfa]', edge: 'border-l-[#7c3aed]' },
  neutral: { chip: 'bg-surface-2 text-muted', edge: 'border-l-[var(--color-line)]' },
};

function Stat({ label, value, hint, tone, icon }: { label: string; value: string; hint?: string; tone: Tone; icon: ReactNode }) {
  return (
    <div className={`card flex gap-3 border-l-4 p-4 ${TONES[tone].edge}`}>
      <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${TONES[tone].chip}`}>{icon}</span>
      <div className="min-w-0">
        <p className="text-sm text-muted">{label}</p>
        <p className="tabular text-xl font-semibold">{value}</p>
        {hint && <p className="text-xs text-muted">{hint}</p>}
      </div>
    </div>
  );
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

const ENTRY_BUTTONS: Array<{ kind: EntryKind; label: string }> = [
  { kind: 'EXPENSE', label: 'Gasto' },
  { kind: 'TRANSFER', label: 'Traslado entre cuentas' },
  { kind: 'FEE', label: 'Comisión o cargo' },
  { kind: 'WITHDRAWAL', label: 'Retiro' },
  { kind: 'DISCREPANCY', label: 'Ajustar descuadre' },
];

/** The close of one day. All numbers shown while the day is open are what the books expect; the server calculates them again when closing. */
function DayBody({ view }: { view: DayView }) {
  const { closeDay, reopenDay } = useCashActions();
  const refreshCash = useRefreshCash();
  const toast = useToast();
  const open = view.status === 'OPEN';
  const cash = view.accounts.find((a) => a.kind === 'CASH' && a.isActive);

  const [lunchSeller, setLunchSeller] = useState(true);
  const [lunchMechanic, setLunchMechanic] = useState(view.isSaturday);
  const [refundAccounts, setRefundAccounts] = useState<Record<string, string>>({});
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [dialog, setDialog] = useState<EntryKind | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [reopening, setReopening] = useState(false);
  const [reason, setReason] = useState('');

  const choices = useMemo(
    () => ({ lunchSeller, lunchMechanic: view.isSaturday && lunchMechanic, refundAccounts }),
    [view, lunchSeller, lunchMechanic, refundAccounts],
  );
  const autoOut = useMemo(() => autoOutByAccount(view, choices), [view, choices]);
  // Un día cerrado ya tiene en sus movimientos lo que hizo el cierre: no se suma otra vez.
  const outflows = useMemo(() => outflowsByType(view, open ? plannedClosingEntries(view, choices) : []), [view, open, choices]);
  const rows = useMemo(() => buildCountRows(view, autoOut, typed), [view, autoOut, typed]);
  const difference = rows.reduce((sum, r) => sum + r.difference, 0);
  const collected = view.accounts.reduce((sum, a) => sum + a.salesIn, 0);
  const manual = view.entries;
  const lunchLabel = formatCop(view.lunchAmount);

  function close() {
    closeDay.mutate(
      {
        day: view.day,
        body: {
          counted: rows.map((r) => ({ accountId: r.account.id, amount: r.counted })),
          lunchSeller,
          lunchMechanic: view.isSaturday && lunchMechanic,
          refunds: view.refunds.map((r) => ({ saleId: r.saleId, accountId: refundAccounts[r.saleId] ?? cash?.id ?? '' })),
        },
      },
      {
        onSuccess: () => {
          toast('success', `Día ${view.day} cerrado`);
          setConfirming(false);
        },
      },
    );
  }

  return (
    <div className="space-y-6">
      {view.blockedReason && open && (
        <p role="status" className="rounded-lg bg-warn-soft px-3 py-2 text-sm font-medium text-warn">
          {view.blockedReason}.
        </p>
      )}
      {!open && view.closed && (
        <p role="status" className="rounded-lg bg-ok-soft px-3 py-2 text-sm font-medium text-ok">
          Día cerrado{view.closed.closedBy ? ` por ${view.closed.closedBy}` : ''}. Total activo contado: {formatCop(view.closed.totalAsset)} ·{' '}
          <Difference value={view.closed.discrepancy} />
        </p>
      )}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <Stat
          tone="accent"
          icon={<TagIcon />}
          label="Vendido hoy"
          value={formatCop(view.sales.total)}
          hint={`${plural(view.sales.count, 'venta', 'ventas')}, pagadas o no`}
        />
        <Stat
          tone="ok"
          icon={<CashIcon />}
          label="Cobrado hoy (entró a las cuentas)"
          value={formatCop(collected)}
          hint={`Lo pagado de las ventas de hoy + abonos de ventas anteriores${view.marketplaceFees > 0 ? ` − comisión de Mercado Libre (${formatCop(view.marketplaceFees)})` : ''}`}
        />
        <Stat
          tone="warn"
          icon={<CreditIcon />}
          label="Quedó a crédito hoy"
          value={formatCop(view.sales.creditPending)}
          hint={
            view.sales.creditCount > 0
              ? `${plural(view.sales.creditCount, 'venta de hoy', 'ventas de hoy')} sin pagar completa · no entra al cuadre`
              : 'Todo lo de hoy quedó pagado'
          }
        />
        <Stat
          tone="neutral"
          icon={<WrenchIcon />}
          label="Mano de obra total"
          value={formatCop(view.sales.labor)}
          hint={`Taller ${formatCop(view.sales.labor - view.sales.mechanic)} · mecánico ${formatCop(view.sales.mechanic)}`}
        />
        <Stat
          tone="mechanic"
          icon={<WrenchIcon />}
          label="Para el mecánico (50 %)"
          value={formatCop(view.sales.mechanic)}
          hint={open ? 'Sale del efectivo al cerrar el día' : 'Pagado del efectivo en el cierre'}
        />
        <Stat
          tone="neutral"
          icon={<CreditIcon />}
          label="Por cobrar en total (crédito)"
          value={formatCop(view.receivable.balance)}
          hint={`${plural(view.receivable.count, 'venta abierta', 'ventas abiertas')} de todos los días · no afecta el cierre`}
        />
      </div>
      {view.sales.creditPending > 0 && (
        <p className="rounded-lg bg-warn-soft px-3 py-2 text-sm text-warn">
          <strong>¿Por qué «vendido» y «cobrado» no coinciden?</strong> Hoy se vendieron {formatCop(view.sales.total)} pero{' '}
          {formatCop(view.sales.creditPending)} quedaron a crédito: esa plata todavía no está en ninguna cuenta, así que no se cuenta en el cuadre. Cuando el
          cliente abone, entra el día del abono.
        </p>
      )}

      <CashOutflows summary={outflows} />

      <section className="space-y-3" aria-labelledby="mov-title">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id="mov-title" className="text-sm font-semibold uppercase tracking-wide text-muted">
            Movimientos del día
          </h3>
          {open && (
            <div className="flex flex-wrap gap-2">
              {ENTRY_BUTTONS.map((b) => (
                <button key={b.kind} type="button" className="btn btn-secondary !min-h-9 text-sm" onClick={() => setDialog(b.kind)}>
                  + {b.label}
                </button>
              ))}
            </div>
          )}
        </div>
        <CashEntries entries={manual} editable={open} />
      </section>

      {open && (
        <section className="space-y-3" aria-labelledby="auto-title">
          <h3 id="auto-title" className="text-sm font-semibold uppercase tracking-wide text-muted">
            Lo que el cierre hace solo
          </h3>
          <div className="space-y-3 rounded-xl border border-line p-3 text-sm">
            <div>
              <p className="font-semibold">Pago al mecánico (sale del efectivo)</p>
              {view.mechanics.length === 0 ? (
                <p className="text-muted">Hoy no hubo mano de obra.</p>
              ) : (
                <ul className="mt-1 space-y-0.5">
                  {view.mechanics.map((m) => (
                    <li key={m.mechanicId} className="flex justify-between">
                      <span>
                        {m.name}{' '}
                        <span className="text-muted">
                          · 50 % de {m.salesCount} {m.salesCount === 1 ? 'venta' : 'ventas'} con mano de obra
                        </span>
                      </span>
                      <strong className="tabular">{formatCop(m.amount)}</strong>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <fieldset>
              <legend className="font-semibold">Almuerzo ({lunchLabel} cada uno, sale del efectivo)</legend>
              <div className="mt-1 flex flex-wrap gap-4">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-[var(--color-primary)]"
                    checked={lunchSeller}
                    onChange={(e) => setLunchSeller(e.target.checked)}
                  />{' '}
                  Vendedor
                </label>
                {view.isSaturday && (
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-[var(--color-primary)]"
                      checked={lunchMechanic}
                      onChange={(e) => setLunchMechanic(e.target.checked)}
                    />{' '}
                    Mecánico (sábado)
                  </label>
                )}
              </div>
              <p className="mt-1 text-xs text-muted">Quita la marca de quien no trabajó ese día.</p>
            </fieldset>

            {view.refunds.length > 0 && (
              <div>
                <p className="font-semibold">Devoluciones por ventas anuladas hoy</p>
                <ul className="mt-1 space-y-2">
                  {view.refunds.map((r) => (
                    <li key={r.saleId} className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        {r.code} {r.customerName && <span className="text-muted">· {r.customerName}</span>} ·{' '}
                        <strong className="tabular">{formatCop(r.amount)}</strong>
                      </span>
                      <span className="flex items-center gap-2">
                        <label htmlFor={`refund-${r.saleId}`} className="text-xs text-muted">
                          Sale de
                        </label>
                        <select
                          id={`refund-${r.saleId}`}
                          className="input !min-h-9 w-auto"
                          value={refundAccounts[r.saleId] ?? cash?.id ?? ''}
                          onChange={(e) => setRefundAccounts((current) => ({ ...current, [r.saleId]: e.target.value }))}
                        >
                          {view.accounts
                            .filter((a) => a.isActive)
                            .map((a) => (
                              <option key={a.id} value={a.id}>
                                {a.name}
                              </option>
                            ))}
                        </select>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </section>
      )}

      <section className="space-y-3" aria-labelledby="count-title">
        <h3 id="count-title" className="text-sm font-semibold uppercase tracking-wide text-muted">
          {open ? 'Cuadre: cuenta lo que hay y compáralo' : 'Cuadre del día'}
        </h3>
        <CashCount rows={rows} readOnly={!open} typed={typed} onType={(id, digits) => setTyped((current) => ({ ...current, [id]: digits }))} />
        {open && difference !== 0 && (
          <p className="rounded-lg bg-warn-soft px-3 py-2 text-sm text-warn" role="status">
            <Difference value={difference} />. Al cerrar queda guardado como descuadre y se suma al acumulado; desde mañana el saldo es lo que contaste.
          </p>
        )}
      </section>

      {closeDay.isError && (
        <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
          {closeDay.error.message}
        </p>
      )}

      {!open && view.reopenBlockedByMonth && <p className="text-sm text-muted">Para corregir este día: {view.reopenBlockedByMonth}.</p>}

      {open ? (
        <div className="flex flex-wrap items-center justify-end gap-3">
          {confirming ? (
            <>
              <span className="text-sm">
                ¿Cerrar el día con un total activo de <strong>{formatCop(rows.reduce((sum, r) => sum + r.counted, 0))}</strong>?
              </span>
              <button type="button" className="btn btn-ghost" onClick={() => setConfirming(false)}>
                No
              </button>
              <button type="button" className="btn btn-primary" onClick={close} disabled={closeDay.isPending}>
                {closeDay.isPending ? 'Cerrando…' : 'Sí, cerrar el día'}
              </button>
            </>
          ) : (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                refreshCash();
                setConfirming(true);
              }}
              disabled={!view.canClose}
            >
              Cerrar el día
            </button>
          )}
        </div>
      ) : (
        view.canReopen && (
          <div className="space-y-2 rounded-xl border border-line p-3">
            {reopening ? (
              <>
                <p className="text-sm">Reabrir deshace el pago al mecánico, el almuerzo, las devoluciones y el descuadre de este cierre. Queda registrado.</p>
                <label htmlFor="reopen-reason" className="block text-sm font-semibold">
                  Motivo
                </label>
                <input id="reopen-reason" className="input" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} data-autofocus />
                <div className="flex gap-2">
                  <button type="button" className="btn btn-ghost" onClick={() => setReopening(false)}>
                    No reabrir
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary !border-danger !text-danger"
                    disabled={reason.trim().length < 3 || reopenDay.isPending}
                    onClick={() =>
                      reopenDay.mutate(
                        { day: view.day, reason: reason.trim() },
                        {
                          onSuccess: () => {
                            toast('success', `Día ${view.day} reabierto`);
                            setReopening(false);
                            setReason('');
                          },
                        },
                      )
                    }
                  >
                    {reopenDay.isPending ? 'Reabriendo…' : 'Sí, reabrir el día'}
                  </button>
                </div>
                {reopenDay.isError && <p className="text-sm font-medium text-danger">{reopenDay.error.message}</p>}
              </>
            ) : (
              <button type="button" className="btn btn-ghost !text-danger" onClick={() => setReopening(true)}>
                Reabrir este día para corregirlo
              </button>
            )}
          </div>
        )
      )}

      {dialog && <CashEntryDialog kind={dialog} day={view.day} accounts={view.accounts} onClose={() => setDialog(null)} />}
    </div>
  );
}

interface PanelProps {
  overview: ConfiguredOverview;
  day: string;
  onDayChange: (day: string) => void;
}

/** Day selector + the day's close. */
export function CashDayPanel({ overview, day, onDayChange }: PanelProps) {
  const query = useCashDay(day);
  const goTo = (next: string) => next >= overview.openingDate && next <= overview.today && onDayChange(next);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2" data-tour="cash-day">
        <button
          type="button"
          className="btn btn-secondary !min-h-10 !px-2"
          onClick={() => goTo(previousDay(day, overview.openingDate))}
          disabled={day <= overview.openingDate}
          aria-label="Día anterior"
        >
          <ChevronIcon direction="left" />
        </button>
        <label htmlFor="cash-day" className="sr-only">
          Día
        </label>
        <input
          id="cash-day"
          type="date"
          className="input !w-44"
          value={day}
          min={overview.openingDate}
          max={overview.today}
          onChange={(e) => e.target.value && goTo(e.target.value)}
        />
        <button
          type="button"
          className="btn btn-secondary !min-h-10 !px-2"
          onClick={() => goTo(followingDay(day, overview.today))}
          disabled={day >= overview.today}
          aria-label="Día siguiente"
        >
          <ChevronIcon direction="right" />
        </button>
        <span className="ml-1 font-semibold first-letter:uppercase">{formatDay(day)}</span>
        {query.data && (
          <span className={`badge ${query.data.status === 'CLOSED' ? 'bg-ok-soft text-ok' : 'bg-warn-soft text-warn'}`}>
            {query.data.status === 'CLOSED' ? 'Cerrado' : 'Abierto'}
          </span>
        )}
      </div>

      {query.isError && (
        <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
          {query.error.message}
        </p>
      )}
      {query.isPending && <div className="skeleton h-72 w-full" />}
      {query.data && <DayBody key={`${query.data.day}-${query.data.status}-${query.data.closed?.closedAt ?? ''}`} view={query.data} />}
    </div>
  );
}
