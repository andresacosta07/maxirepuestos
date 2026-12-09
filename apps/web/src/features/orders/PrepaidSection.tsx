import { formatCop } from '@maxi/shared';
import { MoneyInput } from '../../components/MoneyInput';

/** Lo que la persona eligió en la sección «Pedido de contado» del borrador. */
export interface PrepaidState {
  enabled: boolean;
  /** Dígitos del valor real; vacío mientras no lo cambie (se usa el estimado). */
  amount: string;
  invoiceDate: string;
  reference: string;
  payNow: boolean;
  /** Vacío = la cuenta por defecto (el efectivo). */
  accountId: string;
}

export interface PayContext {
  today: string;
  accounts: Array<{ id: string; name: string; kind: string; balance: number }>;
  /** Por qué hoy no se puede pagar (caja cerrada, sin saldos iniciales); null = se puede. */
  cannotPay: string | null;
}

interface Props {
  supplierName: string;
  supplierPrepaid: boolean;
  state: PrepaidState;
  onChange: (next: PrepaidState) => void;
  estimate: number;
  /** El valor que se mandará (el escrito o el estimado). */
  amount: number;
  accountId: string;
  context: PayContext | null;
  /** Lo que impide guardar (valor vacío, sin saldo…). */
  problem: string | null;
}

/**
 * Pedido DE CONTADO (2026-12-09, decisión del usuario): el proveedor no da crédito y se le paga al hacer el pedido. Aquí se escribe
 * el valor REAL de su factura y, si se marca «Pagar ya», de qué cuenta sale. Viene encendido en los proveedores de contado.
 */
export function PrepaidSection({ supplierName, supplierPrepaid, state, onChange, estimate, amount, accountId, context, problem }: Props) {
  const set = (patch: Partial<PrepaidState>) => onChange({ ...state, ...patch });
  const account = context?.accounts.find((a) => a.id === accountId);
  return (
    <section className={`rounded-xl border px-4 py-3 ${state.enabled ? 'border-accent/40 bg-accent-soft/40' : 'border-line bg-surface-2/40'}`}>
      <label className="flex cursor-pointer items-start gap-3">
        <input
          type="checkbox"
          className="mt-0.5 h-4 w-4 accent-[var(--color-primary)]"
          checked={state.enabled}
          onChange={(e) => set({ enabled: e.target.checked })}
        />
        <span className="text-sm">
          <span className="block font-semibold">Pedido de contado: se le paga a {supplierName} al hacer el pedido</span>
          <span className="block text-muted">
            {supplierPrepaid
              ? 'Este proveedor está marcado como «de contado» (no nos da crédito).'
              : 'Márcalo si este pedido hay que pagarlo antes de que llegue la mercancía.'}{' '}
            La factura queda registrada en Cuentas por pagar desde ya; al llegar la mercancía no se crea otra.
          </span>
        </span>
      </label>

      {state.enabled && (
        <div className="mt-4 space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="pp-amount" className="mb-1 block text-sm font-semibold">
                Valor real de la factura
              </label>
              <MoneyInput id="pp-amount" className="input" value={String(amount || '')} onChange={(digits) => set({ amount: digits === '' ? '0' : digits })} />
              <p className="mt-1 text-xs text-muted">Estimado con el costo de cada producto: {formatCop(estimate)}.</p>
            </div>
            <div>
              <label htmlFor="pp-date" className="mb-1 block text-sm font-semibold">
                Fecha de la factura <span className="font-normal text-muted">(opcional)</span>
              </label>
              <input
                id="pp-date"
                type="date"
                className="input"
                value={state.invoiceDate}
                max={context?.today}
                onChange={(e) => set({ invoiceDate: e.target.value })}
              />
            </div>
            <div>
              <label htmlFor="pp-ref" className="mb-1 block text-sm font-semibold">
                N.º de factura <span className="font-normal text-muted">(opcional)</span>
              </label>
              <input
                id="pp-ref"
                className="input"
                maxLength={60}
                value={state.reference}
                placeholder="Ej. FE-1234"
                autoComplete="off"
                onChange={(e) => set({ reference: e.target.value })}
              />
            </div>
          </div>

          {context?.cannotPay ? (
            <p className="rounded-lg bg-warn-soft px-3 py-2 text-sm text-warn">
              {context.cannotPay} La factura queda <strong>por pagar</strong>; podrás pagarla desde Cuentas por pagar.
            </p>
          ) : (
            <div className="flex flex-wrap items-end gap-4">
              <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-[var(--color-primary)]"
                  checked={state.payNow}
                  onChange={(e) => set({ payNow: e.target.checked })}
                />
                Pagar ya
              </label>
              {state.payNow && (
                <div className="min-w-56">
                  <label htmlFor="pp-account" className="mb-1 block text-sm font-semibold">
                    ¿De qué cuenta sale?
                  </label>
                  <select id="pp-account" className="input" value={accountId} onChange={(e) => set({ accountId: e.target.value })}>
                    {(context?.accounts ?? []).map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} · {formatCop(a.balance)}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <p className="pb-2 text-sm text-muted">
                {state.payNow
                  ? `Sale ${formatCop(amount)}${account ? ` de ${account.name}` : ''} hoy y la factura queda pagada.`
                  : 'La factura queda por pagar.'}
              </p>
            </div>
          )}

          {problem && (
            <p role="alert" className="text-sm font-medium text-danger">
              {problem}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
