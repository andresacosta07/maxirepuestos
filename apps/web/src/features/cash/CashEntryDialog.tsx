import { useState, type FormEvent } from 'react';
import { formatCop } from '@maxi/shared';
import { Dialog } from '../../components/Dialog';
import { MoneyInput } from '../../components/MoneyInput';
import { useToast } from '../../components/Toast';
import { dayBalance, entryFundsProblem, type EntryKind } from './cashMath';
import { useCashActions, type DayAccount } from './cashQueries';

const COPY: Record<EntryKind, { title: string; help: string; noteLabel: string }> = {
  EXPENSE: { title: 'Registrar un gasto', help: 'Un gasto del día (agua, bolsas, aseo…). Siempre sale del efectivo.', noteLabel: 'En qué se gastó' },
  FEE: {
    title: 'Registrar una comisión o cargo',
    help: 'Lo que cobra una cuenta (por ejemplo la comisión de Mercado Libre). Baja el saldo de esa cuenta.',
    noteLabel: 'Detalle',
  },
  WITHDRAWAL: { title: 'Registrar un retiro', help: 'Plata que sacas de una cuenta o del efectivo para ti o para otro uso.', noteLabel: 'Para qué fue' },
  DISCREPANCY: {
    title: 'Ajustar un descuadre',
    help: 'Para compensar un descuadre cuando aparece la causa (por ejemplo, encontraste el recibo que faltaba). Entra al descuadre acumulado.',
    noteLabel: 'Qué pasó',
  },
  TRANSFER: {
    title: 'Trasladar entre cuentas',
    help: 'Pasar plata de una cuenta a otra (Mercado Libre → Cuenta Juan, o consignar efectivo). El total activo no cambia.',
    noteLabel: 'Detalle (opcional)',
  },
};

interface Props {
  kind: EntryKind;
  day: string;
  /** Las cuentas del día, con lo que tiene cada una (para avisar si no alcanza). */
  accounts: DayAccount[];
  onClose: () => void;
}

function AccountSelect({
  id,
  label,
  value,
  onChange,
  accounts,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  accounts: DayAccount[];
}) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-semibold">
        {label}
      </label>
      <select id={id} className="input" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Elige una cuenta</option>
        {accounts.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name} · {formatCop(dayBalance(a))}
          </option>
        ))}
      </select>
    </div>
  );
}

/** One form for the movements typed by hand during the day. The server checks everything again. */
export function CashEntryDialog({ kind, day, accounts, onClose }: Props) {
  const { createEntry, createTransfer } = useCashActions();
  const toast = useToast();
  const copy = COPY[kind];
  const active = accounts.filter((a) => a.isActive);
  const [accountId, setAccountId] = useState('');
  const [toAccountId, setToAccountId] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [sign, setSign] = useState<'PLUS' | 'MINUS'>('PLUS');
  const mutation = kind === 'TRANSFER' ? createTransfer : createEntry;

  const value = Number(amount) || 0;
  const needsAccount = kind === 'FEE' || kind === 'WITHDRAWAL' || kind === 'DISCREPANCY';
  const noteRequired = kind !== 'TRANSFER';
  const fundsProblem = entryFundsProblem(kind, active, { accountId, amount: value, subtracts: sign === 'MINUS' });
  const cash = active.find((a) => a.kind === 'CASH');
  const valid =
    fundsProblem === null &&
    value > 0 &&
    (!needsAccount || accountId !== '') &&
    (kind !== 'TRANSFER' || (accountId !== '' && toAccountId !== '' && accountId !== toAccountId)) &&
    (!noteRequired || note.trim().length >= 3);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid || mutation.isPending) return;
    const done = () => {
      toast('success', 'Movimiento registrado');
      onClose();
    };
    if (kind === 'TRANSFER') createTransfer.mutate({ day, fromAccountId: accountId, toAccountId, amount: value, note: note.trim() }, { onSuccess: done });
    else if (kind === 'EXPENSE') createEntry.mutate({ type: kind, day, amount: value, note: note.trim() }, { onSuccess: done });
    else
      createEntry.mutate(
        { type: kind, day, accountId, amount: kind === 'DISCREPANCY' && sign === 'MINUS' ? -value : value, note: note.trim() },
        { onSuccess: done },
      );
  }

  return (
    <Dialog
      title={copy.title}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" form="cash-entry-form" className="btn btn-primary" disabled={!valid || mutation.isPending}>
            {mutation.isPending ? 'Guardando…' : 'Guardar'}
          </button>
        </>
      }
    >
      <form id="cash-entry-form" onSubmit={submit} className="space-y-4" noValidate>
        <p className="text-sm text-muted">
          {copy.help}
          {kind === 'EXPENSE' && cash && <> Hay {formatCop(dayBalance(cash))} en el efectivo.</>}
        </p>
        {kind === 'TRANSFER' ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <AccountSelect id="ce-from" label="Sale de" value={accountId} onChange={setAccountId} accounts={active} />
            <AccountSelect id="ce-to" label="Entra a" value={toAccountId} onChange={setToAccountId} accounts={active.filter((a) => a.id !== accountId)} />
          </div>
        ) : (
          needsAccount && <AccountSelect id="ce-account" label="Cuenta" value={accountId} onChange={setAccountId} accounts={active} />
        )}
        {kind === 'DISCREPANCY' && (
          <fieldset>
            <legend className="mb-1 text-sm font-semibold">El ajuste…</legend>
            <div className="flex flex-wrap gap-4 text-sm">
              <label className="flex items-center gap-2">
                <input type="radio" name="sign" checked={sign === 'PLUS'} onChange={() => setSign('PLUS')} /> Suma a la cuenta (apareció plata)
              </label>
              <label className="flex items-center gap-2">
                <input type="radio" name="sign" checked={sign === 'MINUS'} onChange={() => setSign('MINUS')} /> Resta de la cuenta (faltó plata)
              </label>
            </div>
          </fieldset>
        )}
        <div>
          <label htmlFor="ce-amount" className="mb-1 block text-sm font-semibold">
            Valor
          </label>
          <MoneyInput id="ce-amount" value={amount} onChange={setAmount} data-autofocus />
        </div>
        <div>
          <label htmlFor="ce-note" className="mb-1 block text-sm font-semibold">
            {copy.noteLabel}
          </label>
          <input id="ce-note" className="input" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
        </div>
        {fundsProblem && (
          <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
            {fundsProblem}
          </p>
        )}
        {mutation.isError && (
          <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
            {mutation.error.message}
          </p>
        )}
      </form>
    </Dialog>
  );
}
