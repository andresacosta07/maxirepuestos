import { useState, type FormEvent } from 'react';
import { LoadErrorRow } from '../../components/LoadError';
import { Dialog } from '../../components/Dialog';
import { PlusIcon } from '../../components/Icons';
import { useToast } from '../../components/Toast';
import { formatInt } from '../../lib/format';
import { useAccounts, useMechanics, useSalesConfigActions, type AccountRow, type MechanicRow } from '../sales/salesQueries';

interface NameDialogProps {
  title: string;
  label: string;
  initial: string;
  pending: boolean;
  error: string | null;
  onSubmit: (name: string) => void;
  onClose: () => void;
}

/** One name field: create or rename a mechanic or an account. */
function SimpleNameDialog({ title, label, initial, pending, error, onSubmit, onClose }: NameDialogProps) {
  const [name, setName] = useState(initial);
  const valid = name.trim().length >= 2 && name.trim() !== initial;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (valid && !pending) onSubmit(name.trim());
  }

  return (
    <Dialog
      title={title}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" form="simple-name-form" className="btn btn-primary" disabled={!valid || pending}>
            {pending ? 'Guardando…' : 'Guardar'}
          </button>
        </>
      }
    >
      <form id="simple-name-form" onSubmit={submit} className="space-y-3" noValidate>
        <label htmlFor="sn-name" className="block text-sm font-semibold">
          {label}
        </label>
        <input id="sn-name" className="input" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} data-autofocus />
        {error && (
          <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
            {error}
          </p>
        )}
      </form>
    </Dialog>
  );
}

const ghost = 'btn btn-ghost !min-h-8 !px-3 text-sm';

/** Configuración › Mecánicos: who gets the mechanic's half of the labor. One is the default so sales need no extra click. */
export function MechanicsTab() {
  const mechanics = useMechanics();
  const { createMechanic, updateMechanic } = useSalesConfigActions();
  const toast = useToast();
  const [dialog, setDialog] = useState<{ item?: MechanicRow } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const change = (row: MechanicRow, body: { isActive?: boolean; isDefault?: boolean }, message: string) => {
    setError(null);
    updateMechanic.mutate({ id: row.id, body }, { onSuccess: () => toast('success', message), onError: (e) => setError(e.message) });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-muted">
          Quien hace el trabajo y recibe la mitad de la mano de obra (50 % para él y 50 % para el taller). El{' '}
          <strong className="text-text">predeterminado</strong> se elige solo en cada venta, para no dar clics de más.
        </p>
        <button type="button" className="btn btn-primary" onClick={() => setDialog({})}>
          <PlusIcon size={18} /> Nuevo mecánico
        </button>
      </div>
      {error && (
        <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
          {error}
        </p>
      )}
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[560px] text-left text-sm">
          <caption className="sr-only">Mecánicos</caption>
          <thead className="text-xs uppercase tracking-wide text-muted">
            <tr>
              <th scope="col" className="px-4 py-3">
                Mecánico
              </th>
              <th scope="col" className="px-4 py-3">
                Ventas
              </th>
              <th scope="col" className="px-4 py-3">
                <span className="sr-only">Acciones</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {mechanics.isPending && (
              <tr>
                <td colSpan={3} className="px-4 py-4">
                  <div className="skeleton h-8 w-full" />
                </td>
              </tr>
            )}
            {mechanics.isError && <LoadErrorRow colSpan={3} what="los mecánicos" error={mechanics.error} onRetry={() => void mechanics.refetch()} />}
            {mechanics.data?.length === 0 && (
              <tr>
                <td colSpan={3} className="px-4 py-6 text-center text-muted">
                  Aún no hay mecánicos. Crea el primero para poder cobrar mano de obra.
                </td>
              </tr>
            )}
            {mechanics.data?.map((row) => (
              <tr key={row.id} className={`border-t border-line ${row.isActive ? '' : 'text-muted'}`}>
                <td className="px-4 py-3">
                  <span className="font-semibold text-text">{row.name}</span>
                  {row.isDefault && <span className="badge ml-2 bg-accent-soft text-accent">Predeterminado</span>}
                  {!row.isActive && <span className="badge ml-2 bg-surface-2 text-muted">Desactivado</span>}
                </td>
                <td className="tabular px-4 py-3">{formatInt(row.salesCount)}</td>
                <td className="px-4 py-3">
                  <div className="flex justify-end gap-1">
                    <button type="button" className={ghost} onClick={() => setDialog({ item: row })}>
                      Renombrar
                    </button>
                    {row.isActive && !row.isDefault && (
                      <button type="button" className={ghost} onClick={() => change(row, { isDefault: true }, 'Mecánico predeterminado actualizado')}>
                        Hacer predeterminado
                      </button>
                    )}
                    <button
                      type="button"
                      className={ghost}
                      onClick={() => change(row, { isActive: !row.isActive }, row.isActive ? 'Mecánico desactivado' : 'Mecánico reactivado')}
                      disabled={updateMechanic.isPending}
                    >
                      {row.isActive ? 'Desactivar' : 'Reactivar'}
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="border-t border-line px-4 py-2 text-xs text-muted">Nada se borra: un mecánico desactivado conserva el historial de sus ventas.</p>
      </div>

      {dialog && (
        <SimpleNameDialog
          title={dialog.item ? 'Renombrar mecánico' : 'Nuevo mecánico'}
          label="Nombre"
          initial={dialog.item?.name ?? ''}
          pending={createMechanic.isPending || updateMechanic.isPending}
          error={(dialog.item ? updateMechanic.error : createMechanic.error)?.message ?? null}
          onClose={() => setDialog(null)}
          onSubmit={(name) => {
            const done = () => {
              toast('success', dialog.item ? 'Nombre actualizado' : 'Mecánico creado');
              setDialog(null);
            };
            if (dialog.item) updateMechanic.mutate({ id: dialog.item.id, body: { name } }, { onSuccess: done });
            else createMechanic.mutate({ name }, { onSuccess: done });
          }}
        />
      )}
    </div>
  );
}

/** Configuración › Cuentas: where the money goes (cash and each account). Used by payments and, later, by the daily close. */
export function AccountsTab() {
  const accounts = useAccounts();
  const { createAccount, updateAccount } = useSalesConfigActions();
  const toast = useToast();
  const [dialog, setDialog] = useState<{ item?: AccountRow } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const toggle = (row: AccountRow) => {
    setError(null);
    updateAccount.mutate(
      { id: row.id, body: { isActive: !row.isActive } },
      { onSuccess: () => toast('success', row.isActive ? 'Cuenta desactivada' : 'Cuenta reactivada'), onError: (e) => setError(e.message) },
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-muted">
          Dónde queda la plata: el efectivo y cada cuenta (Nequi, cuenta bancaria, Mercado Libre…). Cada pago de una venta se registra en una de ellas, y el
          cierre de caja cuadra el total de todas.
        </p>
        <button type="button" className="btn btn-primary" onClick={() => setDialog({})}>
          <PlusIcon size={18} /> Nueva cuenta
        </button>
      </div>
      {error && (
        <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
          {error}
        </p>
      )}
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[560px] text-left text-sm">
          <caption className="sr-only">Cuentas de pago</caption>
          <thead className="text-xs uppercase tracking-wide text-muted">
            <tr>
              <th scope="col" className="px-4 py-3">
                Cuenta
              </th>
              <th scope="col" className="px-4 py-3">
                Pagos
              </th>
              <th scope="col" className="px-4 py-3">
                <span className="sr-only">Acciones</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {accounts.isPending && (
              <tr>
                <td colSpan={3} className="px-4 py-4">
                  <div className="skeleton h-8 w-full" />
                </td>
              </tr>
            )}
            {accounts.isError && <LoadErrorRow colSpan={3} what="las cuentas" error={accounts.error} onRetry={() => void accounts.refetch()} />}
            {accounts.data?.map((row) => (
              <tr key={row.id} className={`border-t border-line ${row.isActive ? '' : 'text-muted'}`}>
                <td className="px-4 py-3">
                  <span className="font-semibold text-text">{row.name}</span>
                  {row.kind === 'CASH' && <span className="badge ml-2 bg-ok-soft text-ok">Efectivo</span>}
                  {!row.isActive && <span className="badge ml-2 bg-surface-2 text-muted">Desactivada</span>}
                </td>
                <td className="tabular px-4 py-3">{formatInt(row.paymentsCount)}</td>
                <td className="px-4 py-3">
                  <div className="flex justify-end gap-1">
                    <button type="button" className={ghost} onClick={() => setDialog({ item: row })}>
                      Renombrar
                    </button>
                    {row.kind !== 'CASH' && (
                      <button type="button" className={ghost} onClick={() => toggle(row)} disabled={updateAccount.isPending}>
                        {row.isActive ? 'Desactivar' : 'Reactivar'}
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="border-t border-line px-4 py-2 text-xs text-muted">
          El efectivo siempre está disponible: de ahí salen los gastos y el pago al mecánico. Las cuentas no se borran, solo se desactivan.
        </p>
      </div>

      {dialog && (
        <SimpleNameDialog
          title={dialog.item ? 'Renombrar cuenta' : 'Nueva cuenta'}
          label="Nombre"
          initial={dialog.item?.name ?? ''}
          pending={createAccount.isPending || updateAccount.isPending}
          error={(dialog.item ? updateAccount.error : createAccount.error)?.message ?? null}
          onClose={() => setDialog(null)}
          onSubmit={(name) => {
            const done = () => {
              toast('success', dialog.item ? 'Nombre actualizado' : 'Cuenta creada');
              setDialog(null);
            };
            if (dialog.item) updateAccount.mutate({ id: dialog.item.id, body: { name } }, { onSuccess: done });
            else createAccount.mutate({ name }, { onSuccess: done });
          }}
        />
      )}
    </div>
  );
}
