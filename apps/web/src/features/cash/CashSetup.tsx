import { useState, type FormEvent } from 'react';
import { formatCop } from '@maxi/shared';
import { MoneyInput } from '../../components/MoneyInput';
import { useToast } from '../../components/Toast';
import { useCashActions, type UnconfiguredOverview } from './cashQueries';
import { formatDay } from './cashMath';

/** Today's date in Bogotá as YYYY-MM-DD (the shop day). */
const todayInBogota = (): string => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });

/** First use: the day the books start and what the cash and each account hold that day. Typed once by the owner. */
export function CashSetup({ overview }: { overview: UnconfiguredOverview }) {
  const { setup } = useCashActions();
  const toast = useToast();
  const [openingDate, setOpeningDate] = useState(todayInBogota);
  const [lunch, setLunch] = useState(String(overview.lunchAmount));
  const [balances, setBalances] = useState<Record<string, string>>({});
  const total = overview.accounts.reduce((sum, a) => sum + (Number(balances[a.id]) || 0), 0);
  const valid = openingDate !== '' && openingDate <= todayInBogota() && lunch !== '';

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid || setup.isPending) return;
    setup.mutate(
      { openingDate, lunchAmount: Number(lunch), balances: overview.accounts.map((a) => ({ accountId: a.id, amount: Number(balances[a.id]) || 0 })) },
      { onSuccess: () => toast('success', 'Saldos iniciales guardados. Ya puedes cerrar el primer día.') },
    );
  }

  return (
    <form onSubmit={submit} className="card max-w-3xl space-y-5 p-6" noValidate>
      <div>
        <h2 className="text-xl font-semibold">Empecemos: los saldos iniciales</h2>
        <p className="mt-1 text-sm text-muted">
          Escribe cuánto había en el efectivo y en cada cuenta al empezar. Desde ese día el sistema calcula el cuadre. Puedes usar los valores de tu último día
          en el Excel (efectivo total y el saldo de cada cuenta). Una vez cierres el primer día ya no se pueden cambiar.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="setup-date" className="mb-1 block text-sm font-semibold">
            Primer día que se cierra con el sistema
          </label>
          <input id="setup-date" type="date" className="input" value={openingDate} max={todayInBogota()} onChange={(e) => setOpeningDate(e.target.value)} />
          {openingDate && <p className="mt-1 text-xs text-muted">{formatDay(openingDate)}. Los saldos de abajo son los del inicio de ese día.</p>}
        </div>
        <div>
          <label htmlFor="setup-lunch" className="mb-1 block text-sm font-semibold">
            Valor del almuerzo del día
          </label>
          <MoneyInput id="setup-lunch" value={lunch} onChange={setLunch} />
          <p className="mt-1 text-xs text-muted">Se puede cambiar después cuando suba.</p>
        </div>
      </div>

      <div>
        <h3 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted">Cuánto hay en cada lugar</h3>
        <ul className="grid gap-3 sm:grid-cols-2">
          {overview.accounts.map((a) => (
            <li key={a.id}>
              <label htmlFor={`bal-${a.id}`} className="mb-1 block text-sm font-semibold">
                {a.name}
              </label>
              <MoneyInput id={`bal-${a.id}`} value={balances[a.id] ?? ''} onChange={(digits) => setBalances((b) => ({ ...b, [a.id]: digits }))} />
            </li>
          ))}
        </ul>
        <p className="mt-3 rounded-lg bg-surface-2 px-3 py-2 text-sm">
          Total activo de partida: <strong className="tabular">{formatCop(total)}</strong>
        </p>
      </div>

      {setup.isError && (
        <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
          {setup.error.message}
        </p>
      )}
      <button type="submit" className="btn btn-primary" disabled={!valid || setup.isPending}>
        {setup.isPending ? 'Guardando…' : 'Guardar saldos iniciales'}
      </button>
    </form>
  );
}
