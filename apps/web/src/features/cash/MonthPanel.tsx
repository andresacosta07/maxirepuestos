import { useMemo, useState } from 'react';
import { LoadError } from '../../components/LoadError';
import { addDays, formatCop, ownerPayOf } from '@maxi/shared';
import { Dialog } from '../../components/Dialog';
import { PlusIcon } from '../../components/Icons';
import { MoneyInput } from '../../components/MoneyInput';
import { MonthPicker } from '../../components/MonthPicker';
import { useToast } from '../../components/Toast';
import { Difference } from './CashCount';
import { useCashActions, useCashMonth, useCashMonths, useRefreshCash, type ConfiguredOverview, type MonthView } from './cashQueries';

/** "2026-10" -> "octubre de 2026". */
const monthName = (month: string): string =>
  new Intl.DateTimeFormat('es-CO', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-15T12:00:00.000Z`));

/** A line of the month: what adds (green, +) or subtracts (red, −); zero lines are greyed out. */
function Row({ label, value, strong, minus }: { label: string; value: number; strong?: boolean; minus?: boolean }) {
  const color = value === 0 ? 'text-muted' : minus ? 'text-danger' : 'text-ok';
  return (
    <div className="flex items-center justify-between gap-3 py-1">
      <dt className={strong ? 'font-semibold' : value === 0 ? 'text-muted' : ''}>{label}</dt>
      <dd className={`tabular ${strong ? 'text-base font-bold' : `font-medium ${color}`}`}>
        {!strong && value > 0 ? (minus ? '− ' : '+ ') : ''}
        {formatCop(value)}
      </dd>
    </div>
  );
}

/** One step of the sharing, like a written sum: "Utilidad − inversión = se puede repartir…". */
function Step({ label, value, sign, total }: { label: string; value: number; sign?: '−' | '='; total?: boolean }) {
  return (
    <div className={`flex items-center justify-between gap-3 py-1 ${total ? 'border-t border-line pt-2 font-semibold' : ''}`}>
      <span className={total ? '' : 'text-muted'}>
        {sign && <span className={`mr-1 inline-block w-4 font-bold ${sign === '−' ? 'text-danger' : 'text-text'}`}>{sign}</span>}
        {label}
      </span>
      <span className={`tabular ${total ? 'text-base font-bold' : 'font-medium'}`}>{formatCop(value)}</span>
    </div>
  );
}

function InvestmentDialog({ current, onClose }: { current: number; onClose: () => void }) {
  const { updateInvestment } = useCashActions();
  const toast = useToast();
  const [value, setValue] = useState(String(current));
  return (
    <Dialog
      title="Inversión que se deja cada mes"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancelar
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={value === '' || updateInvestment.isPending}
            onClick={() =>
              updateInvestment.mutate(Number(value), {
                onSuccess: () => {
                  toast('success', 'Inversión actualizada');
                  onClose();
                },
              })
            }
          >
            Guardar
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-muted">Lo que queda en el negocio de la utilidad de cada mes antes de pagar al vendedor y a los dueños.</p>
        <MoneyInput value={value} onChange={setValue} aria-label="Inversión que se deja" data-autofocus />
        {updateInvestment.isError && <p className="text-sm font-medium text-danger">{updateInvestment.error.message}</p>}
      </div>
    </Dialog>
  );
}

interface OwnerRow {
  key: number;
  accountId: string;
  amount: string;
}

/** The month's profit and how it is shared: the investment stays, the salesperson (the owner decides), the mechanic's bonus (June and December) and what is left for the owners. */
function MonthBody({ view, accounts, overviewToday }: { view: MonthView; accounts: ConfiguredOverview['accounts']; overviewToday: string }) {
  const { closeMonth, reopenMonth } = useCashActions();
  const refreshCash = useRefreshCash();
  const toast = useToast();
  const [seller, setSeller] = useState({ accountId: '', amount: '' });
  const [bonus, setBonus] = useState({ accountId: '', amount: '' });
  const [owners, setOwners] = useState<OwnerRow[]>([{ key: 1, accountId: '', amount: '' }]);
  const [confirming, setConfirming] = useState(false);
  const [reopening, setReopening] = useState(false);
  const [reason, setReason] = useState('');
  const [investmentOpen, setInvestmentOpen] = useState(false);
  const f = view.figures;
  const open = view.status === 'OPEN';

  const sellerPay = Number(seller.amount) || 0;
  const bonusPay = view.bonusMonth ? Number(bonus.amount) || 0 : 0;
  const ownerPay = ownerPayOf(view.utility, view.investmentKeep, sellerPay, bonusPay);
  // With a single account the owners' amount follows what is left; with several, each one is typed.
  const single = owners.length === 1;
  const ownerRows = owners.map((o) => ({ accountId: o.accountId, amount: single ? (ownerPay ?? 0) : Number(o.amount) || 0 }));
  const ownerGiven = ownerRows.reduce((sum, o) => sum + o.amount, 0);

  const problems = useMemo(() => {
    const list: string[] = [];
    if (ownerPay === null) list.push('Lo que le pagas al vendedor y la bonificación pasan de lo que se puede repartir.');
    if (sellerPay > 0 && seller.accountId === '') list.push('Elige la cuenta de la que sale el pago al vendedor.');
    if (bonusPay > 0 && bonus.accountId === '') list.push('Elige la cuenta de la bonificación.');
    if (ownerPay !== null && ownerPay > 0 && ownerRows.some((o) => o.accountId === '')) list.push('Elige la cuenta (o cuentas) del pago a los dueños.');
    if (ownerPay !== null && ownerPay > 0 && ownerGiven !== ownerPay)
      list.push(`Lo repartido entre cuentas debe sumar ${formatCop(ownerPay)} (faltan ${formatCop(ownerPay - ownerGiven)}).`);
    return list;
  }, [ownerPay, sellerPay, seller.accountId, bonusPay, bonus.accountId, ownerRows, ownerGiven]);

  function close() {
    closeMonth.mutate(
      {
        month: view.month,
        body: {
          ...(sellerPay > 0 && { sellerPay: { accountId: seller.accountId, amount: sellerPay } }),
          ...(bonusPay > 0 && { mechanicBonus: { accountId: bonus.accountId, amount: bonusPay } }),
          owner: (ownerPay ?? 0) > 0 ? ownerRows.map((o) => ({ accountId: o.accountId, amount: o.amount })) : [],
        },
      },
      {
        onSuccess: () => {
          toast('success', `Mes de ${monthName(view.month)} cerrado`);
          setConfirming(false);
        },
      },
    );
  }

  const accountSelect = (id: string, value: string, onChange: (value: string) => void) => (
    <select id={id} className="input !min-h-9 w-auto" value={value} onChange={(e) => onChange(e.target.value)} aria-label="Cuenta de la que sale">
      <option value="">Elige la cuenta</option>
      {accounts
        .filter((a) => a.isActive)
        .map((a) => (
          <option key={a.id} value={a.id}>
            {a.name} · {formatCop(a.balance)}
          </option>
        ))}
    </select>
  );

  return (
    <div className="space-y-6">
      {view.blockedReason && open && (
        <p role="status" className="rounded-lg bg-warn-soft px-3 py-2 text-sm font-medium text-warn">
          {view.blockedReason}.
        </p>
      )}
      {!open && view.closed && (
        <p role="status" className="rounded-lg bg-ok-soft px-3 py-2 text-sm font-medium text-ok">
          Mes cerrado. Se pagó: vendedor {formatCop(view.closed.sellerPay)}
          {view.closed.mechanicBonus > 0 && `, bonificación ${formatCop(view.closed.mechanicBonus)}`}, dueños {formatCop(view.closed.ownerPay)}. Quedaron{' '}
          {formatCop(view.closed.investmentKept)} de inversión.
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card p-4" aria-labelledby="gain-title">
          <h3 id="gain-title" className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted">
            Lo que ganó el mes
          </h3>
          <dl>
            <p className="mt-1 text-xs font-semibold uppercase tracking-wide text-ok">Lo que entra</p>
            <Row label="Ganancia de los repuestos vendidos" value={f.productsProfit} />
            <Row label="Repuestos de segunda y comprados por fuera" value={f.usedParts} />
            <Row label="Mano de obra del taller (50 %)" value={f.laborShop} />
            <p className="mt-3 text-xs font-semibold uppercase tracking-wide text-danger">Lo que sale</p>
            <Row label="Comisiones de Mercado Libre" value={f.commissions} minus />
            <Row label="Gastos varios" value={f.expensesMisc} minus />
            <Row label="Almuerzos" value={f.expensesLunch} minus />
            <Row label="Comisiones y cargos" value={f.expensesFees} minus />
            <Row label="Arriendo y servicios pagados" value={f.expensesBills} minus />
            <div className="flex items-center justify-between gap-3 py-1">
              <dt className="text-muted">Descuadre del mes</dt>
              <dd>
                <Difference value={f.discrepancy} />
              </dd>
            </div>
          </dl>
          <div
            className={`mt-3 flex items-center justify-between gap-3 rounded-xl px-4 py-3 ${view.utility >= 0 ? 'bg-ok-soft text-ok' : 'bg-danger-soft text-danger'}`}
          >
            <span className="font-semibold">Utilidad del mes</span>
            <span className="tabular text-2xl font-bold">{formatCop(view.utility)}</span>
          </div>
          <p className="mt-2 text-xs text-muted">Las facturas de proveedores no restan: se pagan con el costo de lo vendido.</p>
        </section>

        <section className="card space-y-3 p-4" aria-labelledby="share-title">
          <h3 id="share-title" className="text-sm font-semibold uppercase tracking-wide text-muted">
            Cómo se reparte
          </h3>
          <div className="rounded-xl bg-surface-2 px-3 py-2 text-sm">
            <Step label="Utilidad del mes" value={view.utility} />
            <Step label="Inversión que se deja" value={open ? view.kept : (view.closed?.investmentKept ?? 0)} sign="−" />
            {open && (
              <button type="button" className="ml-5 text-xs text-accent underline-offset-2 hover:underline" onClick={() => setInvestmentOpen(true)}>
                Cambiar la inversión
              </button>
            )}
            <Step label="Se puede repartir" value={view.distributable} sign="=" total />
          </div>

          {open ? (
            <>
              <div>
                <label htmlFor="seller-amount" className="mb-1 block text-sm font-semibold">
                  Pago al vendedor (tú decides cuánto)
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <MoneyInput id="seller-amount" className="w-44" value={seller.amount} onChange={(amount) => setSeller((s) => ({ ...s, amount }))} />
                  {accountSelect('seller-account', seller.accountId, (accountId) => setSeller((s) => ({ ...s, accountId })))}
                </div>
              </div>
              {view.bonusMonth && (
                <div>
                  <label htmlFor="bonus-amount" className="mb-1 block text-sm font-semibold">
                    Bonificación al mecánico (junio y diciembre)
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    <MoneyInput id="bonus-amount" className="w-44" value={bonus.amount} onChange={(amount) => setBonus((b) => ({ ...b, amount }))} />
                    {accountSelect('bonus-account', bonus.accountId, (accountId) => setBonus((b) => ({ ...b, accountId })))}
                  </div>
                </div>
              )}
              <div className="rounded-xl border-2 border-[var(--color-accent)] bg-accent-soft p-3">
                <div className="flex items-center justify-between gap-3">
                  <span className="font-semibold">Para los dueños (lo que queda)</span>
                  <strong className="tabular text-xl text-accent">{ownerPay === null ? '—' : formatCop(ownerPay)}</strong>
                </div>
                <p className="text-xs text-muted">
                  = Se puede repartir {formatCop(view.distributable)} − vendedor {formatCop(sellerPay)}
                  {view.bonusMonth && ` − bonificación ${formatCop(bonusPay)}`}
                </p>
                {(ownerPay ?? 0) > 0 && (
                  <ul className="mt-2 space-y-2">
                    {owners.map((o) => (
                      <li key={o.key} className="flex flex-wrap items-center gap-2">
                        {accountSelect(`owner-account-${o.key}`, o.accountId, (accountId) =>
                          setOwners((rows) => rows.map((r) => (r.key === o.key ? { ...r, accountId } : r))),
                        )}
                        {single ? (
                          <span className="tabular text-sm font-semibold">{formatCop(ownerPay ?? 0)}</span>
                        ) : (
                          <MoneyInput
                            className="w-40"
                            aria-label="Valor de esta cuenta"
                            value={o.amount}
                            onChange={(amount) => setOwners((rows) => rows.map((r) => (r.key === o.key ? { ...r, amount } : r)))}
                          />
                        )}
                        {owners.length > 1 && (
                          <button
                            type="button"
                            className="btn btn-ghost !min-h-8 !px-2 text-xs text-danger"
                            onClick={() => setOwners((rows) => rows.filter((r) => r.key !== o.key))}
                          >
                            Quitar
                          </button>
                        )}
                      </li>
                    ))}
                    <li>
                      <button
                        type="button"
                        className="btn btn-ghost !min-h-8 !px-2 text-xs"
                        onClick={() => setOwners((rows) => [...rows, { key: Math.max(...rows.map((r) => r.key)) + 1, accountId: '', amount: '' }])}
                      >
                        <PlusIcon size={14} /> Pagar desde otra cuenta
                      </button>
                    </li>
                  </ul>
                )}
              </div>
            </>
          ) : (
            view.closed && (
              <dl className="text-sm">
                <Row label="Pago al vendedor" value={view.closed.sellerPay} />
                {view.closed.mechanicBonus > 0 && <Row label="Bonificación al mecánico" value={view.closed.mechanicBonus} />}
                <Row label="Para los dueños" value={view.closed.ownerPay} strong />
              </dl>
            )
          )}
        </section>
      </div>

      {open && problems.length > 0 && view.canClose && (
        <ul className="list-disc rounded-xl border border-line px-8 py-3 text-sm text-muted" aria-label="Falta para cerrar">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
      {closeMonth.isError && (
        <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
          {closeMonth.error.message}
        </p>
      )}

      {open ? (
        <div className="flex flex-wrap items-center justify-end gap-3">
          {confirming ? (
            <>
              <span className="text-sm">
                ¿Cerrar el mes? Se pagan <strong>{formatCop(sellerPay + bonusPay + (ownerPay ?? 0))}</strong> desde las cuentas elegidas
                {view.payoutDay > overviewToday ? (
                  <>
                    , registrados el <strong>{view.payoutDay}</strong> (el día siguiente, porque el último día del mes ya está cerrado y cuadrado)
                  </>
                ) : (
                  ' hoy'
                )}
                .
              </span>
              <button type="button" className="btn btn-ghost" onClick={() => setConfirming(false)}>
                No
              </button>
              <button type="button" className="btn btn-primary" onClick={close} disabled={closeMonth.isPending}>
                {closeMonth.isPending ? 'Cerrando…' : 'Sí, cerrar el mes'}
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
              disabled={!view.canClose || problems.length > 0}
            >
              Cerrar el mes
            </button>
          )}
        </div>
      ) : (
        view.canReopen && (
          <div className="space-y-2 rounded-xl border border-line p-3">
            {reopening ? (
              <>
                <p className="text-sm">Reabrir devuelve a las cuentas lo que se pagó en este cierre. Queda registrado.</p>
                <input
                  className="input"
                  aria-label="Motivo"
                  placeholder="Motivo"
                  value={reason}
                  maxLength={200}
                  onChange={(e) => setReason(e.target.value)}
                  data-autofocus
                />
                <div className="flex gap-2">
                  <button type="button" className="btn btn-ghost" onClick={() => setReopening(false)}>
                    No reabrir
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary !border-danger !text-danger"
                    disabled={reason.trim().length < 3 || reopenMonth.isPending}
                    onClick={() =>
                      reopenMonth.mutate(
                        { month: view.month, reason: reason.trim() },
                        {
                          onSuccess: () => {
                            toast('success', 'Mes reabierto');
                            setReopening(false);
                            setReason('');
                          },
                        },
                      )
                    }
                  >
                    Sí, reabrir el mes
                  </button>
                </div>
                {reopenMonth.isError && <p className="text-sm font-medium text-danger">{reopenMonth.error.message}</p>}
              </>
            ) : (
              <button type="button" className="btn btn-ghost !text-danger" onClick={() => setReopening(true)}>
                Reabrir este mes para corregirlo
              </button>
            )}
          </div>
        )
      )}
      {investmentOpen && <InvestmentDialog current={view.investmentKeep} onClose={() => setInvestmentOpen(false)} />}
    </div>
  );
}

/** Cierre de mes: pick the month (by default the last one that ended) and share its profit. */
export function MonthPanel({ overview }: { overview: ConfiguredOverview }) {
  // Months start at the month the books start (nothing before it can be closed) and never go past the current one.
  const firstMonth = overview.openingDate.slice(0, 7);
  const thisMonth = overview.today.slice(0, 7);
  const [month, setMonth] = useState(() => {
    const previous = addDays(`${thisMonth}-01`, -1).slice(0, 7);
    return previous >= firstMonth ? previous : thisMonth;
  });
  const query = useCashMonth(month);
  const history = useCashMonths();

  return (
    <div className="space-y-5" data-tour="cash-month">
      <div className="flex flex-wrap items-center gap-3">
        <MonthPicker value={month} onChange={setMonth} min={firstMonth} max={thisMonth} current={thisMonth} />
        {query.data && (
          <span className={`badge ${query.data.status === 'CLOSED' ? 'bg-ok-soft text-ok' : 'bg-warn-soft text-warn'}`}>
            {query.data.status === 'CLOSED' ? 'Cerrado' : 'Abierto'}
          </span>
        )}
      </div>
      <p className="max-w-3xl text-sm text-muted">
        La utilidad es la ganancia de cada repuesto vendido más la mano de obra del taller, menos comisiones, gastos, almuerzos, arriendo y servicios. De ahí se
        deja la inversión, se paga al vendedor (tú decides cuánto), en junio y diciembre la bonificación al mecánico, y lo que queda es el pago para los dueños.
      </p>
      {query.isError && (
        <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
          {query.error.message}
        </p>
      )}
      {query.isPending && <div className="skeleton h-72 w-full" />}
      {query.data && (
        <MonthBody key={`${query.data.month}-${query.data.status}`} view={query.data} accounts={overview.accounts} overviewToday={overview.today} />
      )}

      {history.isError && <LoadError what="los meses cerrados" error={history.error} onRetry={() => void history.refetch()} />}
      {history.data && history.data.length > 0 && (
        <section className="space-y-2" aria-labelledby="month-history">
          <h3 id="month-history" className="text-sm font-semibold uppercase tracking-wide text-muted">
            Meses cerrados
          </h3>
          <ul className="divide-y divide-line rounded-xl border border-line">
            {history.data.map((m) => (
              <li key={m.month} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                <button type="button" className="font-semibold first-letter:uppercase hover:underline" onClick={() => setMonth(m.month)}>
                  {monthName(m.month)}
                </button>
                <span className="text-muted">
                  Utilidad <strong className="tabular text-text">{formatCop(m.utility)}</strong> · vendedor {formatCop(m.sellerPay)} · dueños{' '}
                  {formatCop(m.ownerPay)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
