import { useState, type FormEvent } from 'react';
import { LoadErrorRow } from '../../components/LoadError';
import { PAYABLE_KIND_LABELS, RECURRING_KINDS, formatCop, type RecurringKind } from '@maxi/shared';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { Dialog } from '../../components/Dialog';
import { MonthPicker, monthLabel } from '../../components/MonthPicker';
import { PlusIcon } from '../../components/Icons';
import { MoneyInput } from '../../components/MoneyInput';
import { useToast } from '../../components/Toast';
import { usePayableActions, useRecurringBills, type RecurringBillRow } from './payablesQueries';

function RecurringDialog({ item, onClose }: { item?: RecurringBillRow; onClose: () => void }) {
  const { createRecurring, updateRecurring } = usePayableActions();
  const toast = useToast();
  const [name, setName] = useState(item?.name ?? '');
  const [kind, setKind] = useState<RecurringKind>(item?.kind ?? 'RENT');
  const [amount, setAmount] = useState(item ? String(item.amount) : '');
  const [dueDay, setDueDay] = useState(String(item?.dueDay ?? 5));
  const mutation = item ? updateRecurring : createRecurring;
  const day = Number(dueDay);
  const valid = name.trim().length >= 3 && Number(amount) > 0 && Number.isInteger(day) && day >= 1 && day <= 28;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid || mutation.isPending) return;
    const body = { name: name.trim(), kind, amount: Number(amount), dueDay: day };
    const done = () => {
      toast('success', 'Factura fija guardada');
      onClose();
    };
    if (item) updateRecurring.mutate({ id: item.id, body }, { onSuccess: done });
    else createRecurring.mutate(body, { onSuccess: done });
  }

  return (
    <Dialog
      title={item ? 'Editar factura fija' : 'Nueva factura fija'}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" form="recurring-form" className="btn btn-primary" disabled={!valid || mutation.isPending}>
            Guardar
          </button>
        </>
      }
    >
      <form id="recurring-form" onSubmit={submit} className="space-y-4" noValidate>
        <p className="text-sm text-muted">Un pago que se repite cada mes (arriendo, luz, internet…). Cada mes generas sus facturas con un clic.</p>
        <div>
          <label htmlFor="rb-name" className="mb-1 block text-sm font-semibold">
            Nombre
          </label>
          <input
            id="rb-name"
            className="input"
            value={name}
            maxLength={80}
            placeholder="Ej. Arriendo del local"
            onChange={(e) => setName(e.target.value)}
            data-autofocus
          />
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label htmlFor="rb-kind" className="mb-1 block text-sm font-semibold">
              Tipo
            </label>
            <select id="rb-kind" className="input" value={kind} onChange={(e) => setKind(e.target.value as RecurringKind)}>
              {RECURRING_KINDS.map((k) => (
                <option key={k} value={k}>
                  {PAYABLE_KIND_LABELS[k]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="rb-amount" className="mb-1 block text-sm font-semibold">
              Valor aproximado
            </label>
            <MoneyInput id="rb-amount" value={amount} onChange={setAmount} />
            <p className="mt-1 text-xs text-muted">
              Es una referencia: al pagar escribes el valor real del mes. Actualízalo cuando suba (p. ej. el arriendo cada año).
            </p>
          </div>
          <div>
            <label htmlFor="rb-day" className="mb-1 block text-sm font-semibold">
              Día límite (1 a 28)
            </label>
            <input
              id="rb-day"
              className="input"
              inputMode="numeric"
              value={dueDay}
              onChange={(e) => setDueDay(e.target.value.replace(/\D/g, '').slice(0, 2))}
            />
          </div>
        </div>
        {mutation.isError && (
          <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
            {mutation.error.message}
          </p>
        )}
      </form>
    </Dialog>
  );
}

const currentMonth = (): string => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' }).slice(0, 7);

/** The monthly bills (rent, utilities…) and the button that makes the month's bills from them. */
export function RecurringTab() {
  const bills = useRecurringBills();
  const { updateRecurring, generate, undoGenerate } = usePayableActions();
  const toast = useToast();
  const [dialog, setDialog] = useState<{ item?: RecurringBillRow } | null>(null);
  const thisMonth = currentMonth();
  const [month, setMonth] = useState(thisMonth);
  // Generating or undoing ANOTHER month always asks first (that is how a mistake happens).
  const [confirm, setConfirm] = useState<'generate' | 'undo' | null>(null);
  const isCurrent = month === thisMonth;

  const runGenerate = () =>
    generate.mutate(month, {
      onSuccess: (r) => {
        setConfirm(null);
        toast(
          'success',
          r.created === 0 ? 'Ese mes ya tenía todas sus facturas' : `${r.created} ${r.created === 1 ? 'factura generada' : 'facturas generadas'}`,
        );
      },
    });
  const runUndo = () =>
    undoGenerate.mutate(month, {
      onSuccess: (r) => {
        setConfirm(null);
        toast(
          'success',
          r.voided > 0
            ? `${r.voided} ${r.voided === 1 ? 'factura anulada' : 'facturas anuladas'} de ${monthLabel(month)}${r.withPayments > 0 ? ` (${r.withPayments} con pagos se dejaron)` : ''}`
            : `${monthLabel(month)} no tenía facturas fijas sin pagos para deshacer`,
        );
      },
    });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <p className="max-w-2xl text-sm text-muted">
          Los pagos que se repiten cada mes. <strong className="text-text">Sus facturas se crean solas</strong> al empezar cada mes (la primera vez que abres la
          app) y el menú te avisa unos días antes de la fecha límite. El valor es aproximado: al pagar escribes el real. Si necesitas las de otro mes, genéralas
          abajo (las que ya existen no se duplican).
        </p>
        <button type="button" className="btn btn-primary" onClick={() => setDialog({})}>
          <PlusIcon size={18} /> Nueva factura fija
        </button>
      </div>

      <div className="card flex flex-wrap items-center gap-3 p-4">
        <MonthPicker value={month} onChange={setMonth} current={thisMonth} />
        <button type="button" className="btn btn-secondary" disabled={generate.isPending} onClick={() => (isCurrent ? runGenerate() : setConfirm('generate'))}>
          {generate.isPending ? 'Generando…' : 'Generar las facturas del mes'}
        </button>
        {!isCurrent && (
          <button type="button" className="btn btn-ghost text-danger" onClick={() => setConfirm('undo')}>
            Deshacer las de {monthLabel(month)}
          </button>
        )}
        {isCurrent && <span className="text-xs text-muted">Las de este mes ya se crean solas.</span>}
        {generate.isError && !confirm && <span className="text-sm font-medium text-danger">{generate.error.message}</span>}
      </div>

      {confirm === 'generate' && (
        <ConfirmDialog
          title={`¿Generar las facturas de ${monthLabel(month)}?`}
          confirmLabel="Sí, generarlas"
          tone="ok"
          pending={generate.isPending}
          error={generate.isError ? generate.error.message : null}
          onConfirm={runGenerate}
          onClose={() => setConfirm(null)}
        >
          <p>
            Vas a crear las facturas fijas de <strong>{monthLabel(month)}</strong>, que no es el mes actual ({monthLabel(thisMonth)}). Si fue un error, puedes
            deshacerlo después con «Deshacer».
          </p>
        </ConfirmDialog>
      )}
      {confirm === 'undo' && (
        <ConfirmDialog
          title={`¿Deshacer las facturas de ${monthLabel(month)}?`}
          confirmLabel="Sí, deshacer"
          pending={undoGenerate.isPending}
          error={undoGenerate.isError ? undoGenerate.error.message : null}
          onConfirm={runUndo}
          onClose={() => setConfirm(null)}
        >
          <p>
            Se anulan las facturas fijas de <strong>{monthLabel(month)}</strong> que <strong>no tienen pagos</strong> (las que ya tienen algún pago se dejan).
            Quedan en el historial como anuladas y podrás volver a generarlas si las necesitas.
          </p>
        </ConfirmDialog>
      )}

      <div className="card overflow-x-auto">
        <table className="w-full min-w-[600px] text-left text-sm">
          <caption className="sr-only">Facturas fijas</caption>
          <thead className="text-xs uppercase tracking-wide text-muted">
            <tr>
              {['Nombre', 'Tipo', 'Valor aprox.', 'Día límite', ''].map((h) => (
                <th key={h} scope="col" className="px-3 py-3 font-semibold">
                  {h || <span className="sr-only">Acciones</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {bills.isError && <LoadErrorRow colSpan={5} what="las facturas fijas" error={bills.error} onRetry={() => void bills.refetch()} />}
            {bills.data?.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center text-muted">
                  Aún no hay facturas fijas. Crea el arriendo y los servicios.
                </td>
              </tr>
            )}
            {bills.data?.map((b) => (
              <tr key={b.id} className={`border-t border-line ${b.isActive ? '' : 'text-muted'}`}>
                <td className="px-3 py-3 font-semibold">
                  {b.name}
                  {!b.isActive && <span className="badge ml-2 bg-surface-2 text-muted">Desactivada</span>}
                </td>
                <td className="px-3 py-3">{PAYABLE_KIND_LABELS[b.kind]}</td>
                <td className="tabular px-3 py-3">{formatCop(b.amount)}</td>
                <td className="px-3 py-3">Día {b.dueDay}</td>
                <td className="px-3 py-3">
                  <div className="flex justify-end gap-1">
                    <button type="button" className="btn btn-ghost !min-h-8 !px-3 text-sm" onClick={() => setDialog({ item: b })}>
                      Editar
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost !min-h-8 !px-3 text-sm"
                      onClick={() => updateRecurring.mutate({ id: b.id, body: { isActive: !b.isActive } })}
                    >
                      {b.isActive ? 'Desactivar' : 'Reactivar'}
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {dialog && <RecurringDialog item={dialog.item} onClose={() => setDialog(null)} />}
    </div>
  );
}
