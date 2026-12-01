import { useState, type FormEvent } from 'react';
import { PAYABLE_KINDS, PAYABLE_KIND_LABELS, PAYABLE_STATUS_LABELS, formatCop, insufficientFunds, type Payable, type PayableKind } from '@maxi/shared';
import { Dialog } from '../../components/Dialog';
import { MoneyInput } from '../../components/MoneyInput';
import { useToast } from '../../components/Toast';
import { dash } from '../../lib/format';
import { useCatalogs } from '../../lib/queries';
import { usePayable, usePayableActions, type PayableItem, type PayablesList } from './payablesQueries';

function Field({ id, label, children, hint }: { id: string; label: string; children: React.ReactNode; hint?: string }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-semibold">
        {label}
      </label>
      {children}
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </div>
  );
}

/** Una factura nueva: de proveedor, arriendo, servicio o cualquier otro pago. Se paga después, desde la cuenta que se elija. */
const bogotaToday = (): string => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });

/** La fecha impresa en la factura del proveedor (opcional): el libro fiscal pone la compra en ese día. */
function InvoiceDateField({ id, value, onChange }: { id: string; value: string; onChange: (value: string) => void }) {
  return (
    <Field
      id={id}
      label="Fecha de la factura (opcional)"
      hint="La que trae la factura del proveedor. Vacía = el día en que se registró. La usa el libro fiscal."
    >
      <input id={id} type="date" className="input" value={value} max={bogotaToday()} onChange={(e) => onChange(e.target.value)} />
    </Field>
  );
}

export function PayableFormDialog({ onClose }: { onClose: () => void }) {
  const { create } = usePayableActions();
  const catalogs = useCatalogs();
  const toast = useToast();
  const [kind, setKind] = useState<PayableKind>('SUPPLIER_INVOICE');
  const [description, setDescription] = useState('');
  const [reference, setReference] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [amount, setAmount] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [invoiceDate, setInvoiceDate] = useState('');
  const isInvoice = kind === 'SUPPLIER_INVOICE';
  const valid = description.trim().length >= 3 && Number(amount) > 0 && (!isInvoice || supplierId !== '') && (!invoiceDate || invoiceDate <= bogotaToday());

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid || create.isPending) return;
    create.mutate(
      {
        kind,
        description: description.trim(),
        reference,
        supplierId: isInvoice ? supplierId : '',
        amount: Number(amount),
        dueDate,
        invoiceDate: isInvoice ? invoiceDate : '',
      },
      {
        onSuccess: () => {
          toast('success', 'Factura registrada');
          onClose();
        },
      },
    );
  }

  return (
    <Dialog
      title="Nueva factura o pago por hacer"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" form="payable-form" className="btn btn-primary" disabled={!valid || create.isPending}>
            {create.isPending ? 'Guardando…' : 'Guardar'}
          </button>
        </>
      }
    >
      <form id="payable-form" onSubmit={submit} className="space-y-4" noValidate>
        <Field id="pf-kind" label="Qué es">
          <select id="pf-kind" className="input" value={kind} onChange={(e) => setKind(e.target.value as PayableKind)}>
            {PAYABLE_KINDS.map((k) => (
              <option key={k} value={k}>
                {PAYABLE_KIND_LABELS[k]}
              </option>
            ))}
          </select>
        </Field>
        {isInvoice && (
          <Field id="pf-supplier" label="Proveedor" hint="Las facturas de proveedor se pagan con el costo de lo vendido: no cuentan como gasto del mes.">
            <select id="pf-supplier" className="input" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
              <option value="">Elige el proveedor</option>
              {(catalogs.data?.suppliers ?? [])
                .filter((s) => s.isActive)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
            </select>
          </Field>
        )}
        <Field id="pf-description" label="Descripción">
          <input
            id="pf-description"
            className="input"
            value={description}
            maxLength={200}
            placeholder={isInvoice ? 'Ej. Pedido PED-000012' : 'Ej. Arriendo de diciembre'}
            onChange={(e) => setDescription(e.target.value)}
            data-autofocus
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="pf-amount" label="Valor">
            <MoneyInput id="pf-amount" value={amount} onChange={setAmount} />
          </Field>
          <Field id="pf-due" label="Fecha límite (opcional)">
            <input id="pf-due" type="date" className="input" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          </Field>
        </div>
        {isInvoice && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="pf-ref" label="Número de factura (opcional)">
              <input id="pf-ref" className="input" value={reference} maxLength={60} onChange={(e) => setReference(e.target.value)} />
            </Field>
            <InvoiceDateField id="pf-invoice-date" value={invoiceDate} onChange={setInvoiceDate} />
          </div>
        )}
        {create.isError && (
          <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
            {create.error.message}
          </p>
        )}
      </form>
    </Dialog>
  );
}

/** Pagar (todo o parte de) una factura: la cuenta se elige SIEMPRE y, si no le alcanza, no deja pagar (sin saldo no sale plata). */
export function PayDialog({ bill, accounts, today, onClose }: { bill: PayableItem; accounts: PayablesList['accounts']; today: string; onClose: () => void }) {
  const { pay } = usePayableActions();
  const toast = useToast();
  const [accountId, setAccountId] = useState('');
  const [amount, setAmount] = useState(String(bill.balance));
  const [day, setDay] = useState(today);
  const [note, setNote] = useState('');
  // Los precios cambian cada mes (dólar, servicios, el alza anual del arriendo): por defecto la factura se salda con lo que de verdad se pague.
  const [settle, setSettle] = useState(true);
  const isInvoice = bill.kind === 'SUPPLIER_INVOICE';
  const [invoiceDate, setInvoiceDate] = useState(bill.invoiceDate ?? '');
  const value = Number(amount) || 0;
  const account = accounts.find((a) => a.id === accountId);
  const difference = value - bill.balance;
  // Sin saldo no sale plata (2026-12-01): la API lo exige; aquí se avisa antes de guardar.
  const fundsProblem = account && value > 0 ? insufficientFunds(account.name, account.balance, value) : null;
  const valid =
    fundsProblem === null &&
    accountId !== '' &&
    value > 0 &&
    (settle || value <= bill.balance) &&
    day !== '' &&
    day <= today &&
    (!invoiceDate || invoiceDate <= today);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid || pay.isPending) return;
    pay.mutate(
      { id: bill.id, body: { accountId, amount: value, day, note, settle, ...(isInvoice && invoiceDate && { invoiceDate }) } },
      {
        onSuccess: (updated) => {
          toast('success', updated.status === 'PAID' ? 'Factura pagada completa' : 'Pago registrado');
          onClose();
        },
      },
    );
  }

  return (
    <Dialog
      title={`Pagar: ${bill.description}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" form="pay-form" className="btn btn-primary" disabled={!valid || pay.isPending}>
            {pay.isPending ? 'Registrando…' : 'Registrar pago'}
          </button>
        </>
      }
    >
      <form id="pay-form" onSubmit={submit} className="space-y-4" noValidate>
        <p className="text-sm text-muted">
          Valor de referencia <strong className="text-text">{formatCop(bill.balance)}</strong> (el real puede variar). La plata sale de la cuenta que elijas y
          baja su saldo.
        </p>
        <Field id="pay-account" label="¿De qué cuenta sale?">
          <select id="pay-account" className="input" value={accountId} onChange={(e) => setAccountId(e.target.value)} data-autofocus>
            <option value="">Elige la cuenta</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} · {formatCop(a.balance)}
              </option>
            ))}
          </select>
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            id="pay-amount"
            label={settle ? 'Valor real pagado' : 'Valor del pago'}
            hint={settle ? 'Escribe lo que realmente pagas.' : 'Puedes pagar una parte.'}
          >
            <MoneyInput id="pay-amount" value={amount} onChange={setAmount} />
          </Field>
          <Field id="pay-day" label="Día del pago">
            <input id="pay-day" type="date" className="input" value={day} max={today} onChange={(e) => setDay(e.target.value)} />
          </Field>
        </div>
        <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line p-3 text-sm">
          <input type="checkbox" className="mt-1 h-4 w-4 accent-[var(--color-primary)]" checked={settle} onChange={(e) => setSettle(e.target.checked)} />
          <span>
            <strong>Con este pago la factura queda saldada</strong>
            <span className="block text-muted">
              Los valores cambian (dólar, listas de precios, servicios de cada mes, el alza del arriendo): la factura queda pagada con lo que escribas, sea más
              o menos. Desmárcalo si es solo un abono.
            </span>
          </span>
        </label>
        {settle && value > 0 && difference !== 0 && (
          <p className={`rounded-lg px-3 py-2 text-sm ${difference > 0 ? 'bg-warn-soft text-warn' : 'bg-ok-soft text-ok'}`}>
            {difference > 0 ? `Pagas ${formatCop(difference)} más que la referencia.` : `Pagas ${formatCop(-difference)} menos que la referencia.`} La factura
            queda pagada por {formatCop(bill.paidTotal + value)}.
          </p>
        )}
        {!settle && value > bill.balance && (
          <p className="text-xs font-medium text-danger">Un abono no puede superar lo que falta. Si el valor real cambió, marca «queda saldada».</p>
        )}
        {fundsProblem && (
          <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
            {fundsProblem}
          </p>
        )}
        {isInvoice && <InvoiceDateField id="pay-invoice-date" value={invoiceDate} onChange={setInvoiceDate} />}
        <Field id="pay-note" label="Nota (opcional)">
          <input id="pay-note" className="input" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
        </Field>
        {pay.isError && (
          <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
            {pay.error.message}
          </p>
        )}
      </form>
    </Dialog>
  );
}

/** La fecha de la factura se puede escribir o corregir cuando sea (el libro fiscal mueve la compra a ese día). */
function InvoiceDateEditor({ bill }: { bill: Payable }) {
  const { update } = usePayableActions();
  const toast = useToast();
  const [value, setValue] = useState(bill.invoiceDate ?? '');
  const changed = value !== (bill.invoiceDate ?? '');
  const registered = new Date(bill.createdAt).toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });
  return (
    <div className="space-y-2 rounded-xl border border-line p-3">
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-48 flex-1">
          <InvoiceDateField id="pd-invoice-date" value={value} onChange={setValue} />
        </div>
        <button
          type="button"
          className="btn btn-secondary"
          disabled={!changed || update.isPending || (value !== '' && value > bogotaToday())}
          onClick={() =>
            update.mutate(
              { id: bill.id, body: { invoiceDate: value || null } },
              { onSuccess: () => toast('success', value ? 'Fecha de la factura guardada' : 'Fecha de la factura quitada') },
            )
          }
        >
          Guardar fecha
        </button>
      </div>
      <p className="text-xs text-muted">En el libro fiscal esta compra va el {bill.invoiceDate ?? `${registered} (día en que se registró)`}.</p>
      {update.isError && <p className="text-sm font-medium text-danger">{update.error.message}</p>}
    </div>
  );
}

/** La factura, sus pagos (cada uno se deshace mientras su día esté abierto) y, si no tiene pagos, anularla. */
export function PayableDetailDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const { data: bill, isLoading, isError, error } = usePayable(id);
  const { voidPayment, voidPayable } = usePayableActions();
  const toast = useToast();
  const [voiding, setVoiding] = useState<string | 'bill' | null>(null);
  const [reason, setReason] = useState('');

  return (
    <Dialog title={bill ? bill.description : 'Factura'} onClose={onClose}>
      {isLoading && <div className="skeleton h-40 w-full" />}
      {isError && (
        <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
          {error.message}
        </p>
      )}
      {bill && (
        <div className="space-y-4 text-sm">
          <dl className="grid gap-3 sm:grid-cols-2">
            <div>
              <dt className="text-xs text-muted">Tipo</dt>
              <dd className="font-medium">{PAYABLE_KIND_LABELS[bill.kind]}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Estado</dt>
              <dd className="font-medium">{PAYABLE_STATUS_LABELS[bill.status]}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Proveedor</dt>
              <dd className="font-medium">{dash(bill.supplier?.name)}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Número de factura</dt>
              <dd className="font-medium">{dash(bill.reference)}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Valor · pagado · falta</dt>
              <dd className="tabular font-medium">
                {formatCop(bill.amount)} · {formatCop(bill.paidTotal)} · {formatCop(bill.balance)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Fecha límite</dt>
              <dd className="font-medium">{dash(bill.dueDate)}</dd>
            </div>
          </dl>
          {bill.kind === 'SUPPLIER_INVOICE' && bill.status !== 'VOID' && <InvoiceDateEditor bill={bill} />}
          {bill.status === 'VOID' && <p className="rounded-lg bg-danger-soft px-3 py-2 text-danger">Anulada: {dash(bill.voidReason)}</p>}

          <div>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Pagos</h3>
            {bill.payments.length === 0 ? (
              <p className="text-muted">Aún no se ha pagado nada.</p>
            ) : (
              <ul className="divide-y divide-line rounded-xl border border-line">
                {bill.payments.map((p) => (
                  <li key={p.id} className="px-3 py-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        <strong>{p.account}</strong>{' '}
                        <span className="text-muted">
                          · {p.day} · {p.user}
                        </span>
                      </span>
                      <span className="flex items-center gap-2">
                        <span className="tabular font-semibold">{formatCop(p.amount)}</span>
                        <button
                          type="button"
                          className="btn btn-ghost !min-h-8 !px-2 text-xs text-danger"
                          onClick={() => setVoiding(voiding === p.id ? null : p.id)}
                        >
                          Anular pago
                        </button>
                      </span>
                    </div>
                    {voiding === p.id && (
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <input
                          className="input max-w-xs"
                          aria-label="Motivo"
                          placeholder="Motivo"
                          value={reason}
                          maxLength={200}
                          onChange={(e) => setReason(e.target.value)}
                          data-autofocus
                        />
                        <button
                          type="button"
                          className="btn btn-secondary !border-danger !text-danger"
                          disabled={reason.trim().length < 3 || voidPayment.isPending}
                          onClick={() =>
                            voidPayment.mutate(
                              { entryId: p.id, reason: reason.trim() },
                              {
                                onSuccess: () => {
                                  toast('success', 'Pago anulado');
                                  setVoiding(null);
                                  setReason('');
                                },
                              },
                            )
                          }
                        >
                          Confirmar
                        </button>
                        {voidPayment.isError && <span className="text-xs font-medium text-danger">{voidPayment.error.message}</span>}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {bill.status !== 'VOID' && bill.paidTotal === 0 && (
            <div>
              {voiding === 'bill' ? (
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    className="input max-w-xs"
                    aria-label="Motivo"
                    placeholder="Motivo de la anulación"
                    value={reason}
                    maxLength={200}
                    onChange={(e) => setReason(e.target.value)}
                    data-autofocus
                  />
                  <button
                    type="button"
                    className="btn btn-secondary !border-danger !text-danger"
                    disabled={reason.trim().length < 3 || voidPayable.isPending}
                    onClick={() =>
                      voidPayable.mutate(
                        { id: bill.id, reason: reason.trim() },
                        {
                          onSuccess: () => {
                            toast('success', 'Factura anulada');
                            onClose();
                          },
                        },
                      )
                    }
                  >
                    Sí, anular la factura
                  </button>
                  {voidPayable.isError && <span className="text-xs font-medium text-danger">{voidPayable.error.message}</span>}
                </div>
              ) : (
                <button type="button" className="btn btn-ghost !text-danger" onClick={() => setVoiding('bill')}>
                  Anular esta factura
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </Dialog>
  );
}
