import { useState } from 'react';
import { formatCop, insufficientFunds } from '@maxi/shared';
import { Dialog } from '../../components/Dialog';
import { PartName } from '../../components/PartName';
import { formatInt } from '../../lib/format';
import { useCreateOrder } from '../../lib/queries';
import type { OrderDetail } from '../../lib/types';
import { usePayables } from '../payables/payablesQueries';
import { useSalesRegister } from '../sales/salesQueries';
import { defaultPayAccount, estimatedInvoice, type DraftLine } from './draftMath';
import { RequestDocument } from './OrderRequest';
import { PrepaidSection, type PayContext, type PrepaidState } from './PrepaidSection';
import { SupplierCatalog } from './SupplierCatalog';

export type { DraftLine } from './draftMath';

export interface OrderDraft {
  supplierId: string;
  supplierName: string;
  /** Proveedor de contado: la sección de pago viene encendida y con «Pagar ya» desde el efectivo. */
  supplierPrepaid: boolean;
  lines: DraftLine[];
}

interface Props {
  draft: OrderDraft;
  onClose: () => void;
  /** Called once the order is saved (the screen then offers the ways to send it). */
  onSaved: (order: OrderDetail) => void;
}

/** Lo necesario para pagar hoy: cuentas con saldo, el día y si la caja lo permite. null mientras carga. */
function usePayContext(enabled: boolean): PayContext | null {
  const payables = usePayables('OPEN');
  const register = useSalesRegister();
  if (!enabled || !payables.data || !register.data) return null;
  const cannotPay =
    payables.data.summary.available === null
      ? 'Todavía no hay saldos iniciales en Cierre de caja, así que no se puede pagar desde aquí.'
      : register.data.closed
        ? 'La caja de hoy está cerrada.'
        : null;
  return { today: payables.data.today, accounts: payables.data.accounts, cannotPay };
}

/**
 * The request before it exists: nothing is saved until the person confirms, so they can still back out. Desde 2026-12-09 se pueden
 * cambiar cantidades, quitar productos y agregar CUALQUIER producto del proveedor (esté o no en «Por pedir»), y marcar el pedido
 * como de contado (la factura nace con el pedido y se puede pagar ya).
 */
export function DraftOrderDialog({ draft, onClose, onSaved }: Props) {
  const create = useCreateOrder();
  const [lines, setLines] = useState(draft.lines.map((l) => ({ ...l, typed: String(l.quantity) })));
  const [picking, setPicking] = useState(draft.lines.length === 0);
  const [prepaid, setPrepaid] = useState<PrepaidState>({
    enabled: draft.supplierPrepaid,
    amount: '',
    invoiceDate: '',
    reference: '',
    payNow: true,
    accountId: '',
  });
  const context = usePayContext(prepaid.enabled);

  const parsed = lines.map((l) => ({ ...l, quantity: Number(l.typed) }));
  const quantitiesOk = parsed.every((l) => Number.isInteger(l.quantity) && l.quantity >= 1 && l.quantity <= 1_000_000);
  const units = quantitiesOk ? parsed.reduce((sum, l) => sum + l.quantity, 0) : 0;
  const estimate = estimatedInvoice(parsed);
  const amount = prepaid.amount === '' ? estimate : Number(prepaid.amount);
  const accountId = prepaid.accountId || defaultPayAccount(context?.accounts ?? []);
  const paying = lines.length > 0 && prepaid.enabled && prepaid.payNow && context !== null && context.cannotPay === null;
  const account = context?.accounts.find((a) => a.id === accountId);

  const prepaidProblem = !prepaid.enabled
    ? null
    : !(amount > 0)
      ? 'Escribe el valor real de la factura.'
      : context && prepaid.invoiceDate > context.today
        ? 'La fecha de la factura no puede ser futura.'
        : paying && account
          ? insufficientFunds(account.name, account.balance, amount)
          : null;
  const ready = lines.length > 0 && quantitiesOk && prepaidProblem === null && (!prepaid.enabled || context !== null);

  function confirm() {
    if (create.isPending || !ready) return; // a second click must never create a second order
    create.mutate(
      {
        supplierId: draft.supplierId,
        lines: parsed.map((l) => ({ productId: l.productId, quantity: l.quantity })),
        ...(prepaid.enabled && {
          prepayment: {
            amount,
            ...(prepaid.invoiceDate && { invoiceDate: prepaid.invoiceDate }),
            ...(prepaid.reference.trim() && { reference: prepaid.reference.trim() }),
            ...(paying && { payFromAccountId: accountId }),
          },
        }),
      },
      { onSuccess: onSaved },
    );
  }

  const footer = (
    <>
      <button type="button" className="btn btn-ghost" onClick={onClose} disabled={create.isPending}>
        Cancelar, no hacer el pedido
      </button>
      <button type="button" className="btn btn-primary" onClick={confirm} disabled={create.isPending || !ready}>
        {create.isPending ? 'Guardando…' : paying ? `Confirmar, guardar y pagar ${formatCop(amount)}` : 'Confirmar y guardar el pedido'}
      </button>
    </>
  );

  return (
    <Dialog title={`Revisa el pedido a ${draft.supplierName}`} onClose={onClose} footer={footer} size="full">
      <div className="space-y-4">
        <p className="rounded-xl bg-warn-soft px-3 py-2 text-sm text-warn">
          <strong>Todavía no se ha guardado nada.</strong>{' '}
          {lines.length > 0
            ? `Revisa ${lines.length === 1 ? 'el producto' : `los ${formatInt(lines.length)} productos`} (${formatInt(units)} ${units === 1 ? 'unidad' : 'unidades'}). Si todo está bien, confirma; después podrás enviarlo por WhatsApp, correo o imprimirlo.`
            : `Busca y agrega los productos que quieres pedir a ${draft.supplierName}.`}
        </p>

        {lines.length > 0 && (
          <div className="overflow-x-auto rounded-xl border border-line">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="bg-surface-2/60 text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th scope="col" className="px-3 py-2">
                    Producto
                  </th>
                  <th scope="col" className="px-3 py-2">
                    Cantidad
                  </th>
                  <th scope="col" className="px-3 py-2 text-right">
                    Costo aprox.
                  </th>
                  <th scope="col" className="px-3 py-2">
                    <span className="sr-only">Quitar</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {parsed.map((l) => (
                  <tr key={l.productId} className="border-t border-line">
                    <td className="max-w-[24rem] px-3 py-2">
                      <PartName category={l.category} application={l.application} brand={l.brand} partRef={l.ref} sku={l.sku} />
                    </td>
                    <td className="px-3 py-2">
                      <label className="sr-only" htmlFor={`dq-${l.productId}`}>
                        Cantidad a pedir de {l.brand} {l.ref}
                      </label>
                      <input
                        id={`dq-${l.productId}`}
                        className="input tabular !min-h-9 !w-20"
                        type="number"
                        inputMode="numeric"
                        min={1}
                        step={1}
                        value={l.typed}
                        aria-invalid={!(Number.isInteger(l.quantity) && l.quantity >= 1)}
                        onChange={(e) => setLines((list) => list.map((x) => (x.productId === l.productId ? { ...x, typed: e.target.value } : x)))}
                      />
                    </td>
                    <td className="tabular px-3 py-2 text-right">{l.unitCost && l.quantity > 0 ? formatCop(l.unitCost * l.quantity) : '—'}</td>
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        className="btn btn-ghost !min-h-8 !px-2 text-xs"
                        onClick={() => setLines((list) => list.filter((x) => x.productId !== l.productId))}
                      >
                        Quitar
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {!quantitiesOk && <p className="text-sm font-medium text-danger">Escribe cantidades enteras de 1 o más.</p>}

        {picking ? (
          <SupplierCatalog
            supplierId={draft.supplierId}
            supplierName={draft.supplierName}
            inOrder={new Set(lines.map((l) => l.productId))}
            onAdd={(p) => {
              setLines((list) => [
                ...list,
                {
                  productId: p.id,
                  sku: p.sku,
                  brand: p.brand.name,
                  ref: p.manufacturerRef,
                  category: p.category.name,
                  application: p.applicationText,
                  quantity: 1,
                  unitCost: p.costWithIva,
                  typed: '1',
                },
              ]);
            }}
            onClose={() => setPicking(false)}
          />
        ) : (
          <button type="button" className="btn btn-outline-accent" onClick={() => setPicking(true)}>
            + Agregar otro producto de {draft.supplierName}
          </button>
        )}

        <PrepaidSection
          supplierName={draft.supplierName}
          supplierPrepaid={draft.supplierPrepaid}
          state={prepaid}
          onChange={setPrepaid}
          estimate={estimate}
          amount={amount}
          accountId={accountId}
          context={context}
          problem={prepaidProblem}
        />

        {lines.length > 0 && quantitiesOk && (
          <div className="rounded-xl border border-line bg-white p-5 shadow-card">
            <RequestDocument
              data={{
                code: 'Borrador',
                createdAt: new Date().toISOString(),
                supplierName: draft.supplierName,
                lines: parsed.map((l) => ({
                  id: l.productId,
                  brand: l.brand,
                  ref: l.ref,
                  category: l.category,
                  application: l.application,
                  quantity: l.quantity,
                })),
              }}
            />
          </div>
        )}
        {create.isError && (
          <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
            {create.error.message}
          </p>
        )}
      </div>
    </Dialog>
  );
}
