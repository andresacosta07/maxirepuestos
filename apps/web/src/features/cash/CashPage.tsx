import { useState, type FormEvent } from 'react';
import { formatCop } from '@maxi/shared';
import { Dialog } from '../../components/Dialog';
import { MoneyInput } from '../../components/MoneyInput';
import { TabPanel, Tabs } from '../../components/Tabs';
import { useToast } from '../../components/Toast';
import { accountLook } from './accountStyle';
import { Difference } from './CashCount';
import { CashDayPanel } from './CashDayPanel';
import { CashHistory } from './CashHistory';
import { CashSetup } from './CashSetup';
import { CashTransfers } from './CashTransfers';
import { MonthPanel } from './MonthPanel';
import { useCashActions, useCashOverview, type ConfiguredOverview } from './cashQueries';

const TABS = [
  { id: 'day', label: 'Cierre del día' },
  { id: 'history', label: 'Cierres y descuadre' },
  { id: 'transfers', label: 'Traslados' },
  { id: 'month', label: 'Cierre de mes' },
] as const;
type TabId = (typeof TABS)[number]['id'];

function LunchDialog({ current, onClose }: { current: number; onClose: () => void }) {
  const { updateLunch } = useCashActions();
  const toast = useToast();
  const [value, setValue] = useState(String(current));

  function submit(event: FormEvent) {
    event.preventDefault();
    if (value === '' || updateLunch.isPending) return;
    updateLunch.mutate(Number(value), {
      onSuccess: () => {
        toast('success', 'Valor del almuerzo actualizado');
        onClose();
      },
    });
  }

  return (
    <Dialog
      title="Valor del almuerzo"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" form="lunch-form" className="btn btn-primary" disabled={value === '' || updateLunch.isPending}>
            Guardar
          </button>
        </>
      }
    >
      <form id="lunch-form" onSubmit={submit} className="space-y-3" noValidate>
        <p className="text-sm text-muted">Se usa en los próximos cierres. Los días ya cerrados no cambian.</p>
        <MoneyInput value={value} onChange={setValue} aria-label="Valor del almuerzo" data-autofocus />
        {updateLunch.isError && <p className="text-sm font-medium text-danger">{updateLunch.error.message}</p>}
      </form>
    </Dialog>
  );
}

/** One account: its colour and icon, and how much it holds now (big and easy to read). */
function AccountCard({ account }: { account: ConfiguredOverview['accounts'][number] }) {
  const look = accountLook(account);
  return (
    <li className={`card flex items-center gap-3 border-l-4 p-4 ${look.edge}`}>
      <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl ${look.chip}`}>{look.icon}</span>
      <span className="min-w-0">
        <span className="block truncate text-sm text-muted">{account.name}</span>
        <span className={`tabular block text-xl font-semibold ${account.balance < 0 ? 'text-danger' : ''}`}>{formatCop(account.balance)}</span>
      </span>
    </li>
  );
}

function Summary({ overview, onLunch }: { overview: ConfiguredOverview; onLunch: () => void }) {
  return (
    <div className="space-y-3" data-tour="cash-summary">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {/*
          Not `.card`: its background (outside Tailwind's layers) would win over the gradient and leave white text on white.
          Brand blue fixed in BOTH themes: white on #1134c3 = 9.1:1 (the lighter dark-mode accent gave only 2.7:1).
        */}
        <div className="rounded-2xl border border-transparent bg-gradient-to-br from-[#1134c3] to-[#0b2490] p-4 text-white shadow-[var(--elev-card)]">
          <p className="text-sm text-white/80">Total activo (según el sistema)</p>
          <p className="tabular text-3xl font-bold">{formatCop(overview.totalAsset)}</p>
          <p className="text-xs text-white/80">Toda la plata del negocio: efectivo + cuentas</p>
        </div>
        <div className="card p-4">
          <p className="text-sm text-muted">Descuadre acumulado</p>
          <p className="text-xl">
            <Difference value={overview.discrepancyTotal} />
          </p>
          <p className="text-xs text-muted">Suma de lo que faltó o sobró al contar</p>
        </div>
        <div className="card p-4">
          <p className="text-sm text-muted">Días por cerrar</p>
          <p className={`tabular text-2xl font-semibold ${overview.pendingDays > 0 ? 'text-warn' : 'text-ok'}`}>{overview.pendingDays}</p>
          <p className="text-xs text-muted">
            {overview.lastClosedDay ? `Último cierre: ${overview.lastClosedDay}` : `Los libros empiezan el ${overview.openingDate}`}
          </p>
        </div>
        <div className="card flex flex-col justify-between p-4">
          <div>
            <p className="text-sm text-muted">Almuerzo del día</p>
            <p className="tabular text-2xl font-semibold">{formatCop(overview.lunchAmount)}</p>
          </div>
          <button type="button" className="btn btn-ghost !min-h-8 !justify-start !px-0 text-sm" onClick={onLunch}>
            Cambiar valor
          </button>
        </div>
      </div>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5" aria-label="Saldo de cada cuenta">
        {overview.accounts.map((a) => (
          <AccountCard key={a.id} account={a} />
        ))}
      </ul>
    </div>
  );
}

/** Cierre de caja (administrator only): the daily cuadre of the cash and every account, with the accumulated discrepancy. */
export function CashPage() {
  const overview = useCashOverview();
  const [tab, setTab] = useState<TabId>('day');
  const [picked, setPicked] = useState<string | null>(null);
  const [lunchOpen, setLunchOpen] = useState(false);
  const data = overview.data;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-semibold">Cierre de caja</h1>
        <p className="text-muted">Cuadra el efectivo y las cuentas cada día, con los gastos, el almuerzo y el pago al mecánico.</p>
      </div>

      {overview.isError && (
        <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
          {overview.error.message}
        </p>
      )}
      {overview.isPending && <div className="skeleton h-40 w-full" />}
      {data && !data.configured && <CashSetup overview={data} />}
      {data?.configured && (
        <>
          <Summary overview={data} onLunch={() => setLunchOpen(true)} />
          <div data-tour="cash-tabs">
            <Tabs tabs={TABS} active={tab} onChange={(id) => setTab(id as TabId)} label="Secciones del cierre" idPrefix="cash" />
          </div>
          <TabPanel idPrefix="cash" active={tab}>
            {tab === 'day' ? (
              <CashDayPanel overview={data} day={picked ?? (data.nextDay <= data.today ? data.nextDay : data.today)} onDayChange={setPicked} />
            ) : tab === 'history' ? (
              <CashHistory
                overview={data}
                onOpenDay={(day) => {
                  setPicked(day);
                  setTab('day');
                }}
              />
            ) : tab === 'transfers' ? (
              <CashTransfers overview={data} />
            ) : (
              <MonthPanel overview={data} />
            )}
          </TabPanel>
          {lunchOpen && <LunchDialog current={data.lunchAmount} onClose={() => setLunchOpen(false)} />}
        </>
      )}
    </div>
  );
}
