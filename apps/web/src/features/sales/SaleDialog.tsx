import { useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import { formatCop } from '@maxi/shared';
import { Dialog } from '../../components/Dialog';
import { PlusIcon } from '../../components/Icons';
import { MoneyInput } from '../../components/MoneyInput';
import { useUser } from '../../lib/auth';
import { useDebounced } from '../inventory/useDebounced';
import { SaleCustomerForm } from './SaleCustomerForm';
import { SaleLines } from './SaleLines';
import { SaleProductSearch } from './SaleProductSearch';
import { SalePayments } from './SalePayments';
import {
  EMPTY_DRAFT,
  addManual,
  addPayment,
  draftErrors,
  draftTotals,
  outsideBelowCost,
  payAllWith,
  realProfit,
  removeLine,
  removePayment,
  toSaleInput,
  updateLine,
  updatePayment,
  type Draft,
} from './saleDraft';
import { RegisterClosedNotice } from './RegisterClosedNotice';
import { useCreateSale, usePriceChecks, useSaleOptions, useSalesRegister, type SaleResult } from './salesQueries';
import type { SellerProduct } from '../catalog/sellerQueries';

interface Props {
  draft: Draft;
  setDraft: Dispatch<SetStateAction<Draft>>;
  /** Agrega un repuesto desde el buscador de la venta (sin cerrar la ventana). */
  onAddProduct: (product: SellerProduct) => void;
  onClose: () => void;
  onSaved: (sale: SaleResult) => void;
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h3 className="text-sm font-semibold uppercase tracking-wide text-muted">{title}</h3>
      {children}
    </section>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-muted">{label}</dt>
      <dd className={`tabular ${strong ? 'text-lg font-semibold' : 'font-medium'}`}>{value}</dd>
    </div>
  );
}

/** «Venta actual»: lines, customer and vehicle, payments. The API checks everything again when it is saved. */
export function SaleDialog({ draft, setDraft, onAddProduct, onClose, onSaved }: Props) {
  const options = useSaleOptions();
  const create = useCreateSale();
  const [confirmingClear, setConfirmingClear] = useState(false);

  const isMarketplace = draft.channel === 'MERCADO_LIBRE';
  const isAdmin = useUser().role === 'ADMIN';
  // En Mercado Libre se necesita la utilidad de cada repuesto (no solo de los que cambiaron de precio) para la utilidad real, y el
  // administrador ve el desglose del costo de todos.
  const checks = usePriceChecks(useDebounced(draft.lines), isMarketplace || isAdmin);
  const totals = draftTotals(draft);
  const real = isMarketplace ? realProfit(draft, new Map(draft.lines.map((l) => [l.key, checks.get(l.key)?.profitAmount]))) : null;
  const errors = useMemo(() => draftErrors(draft), [draft]);
  const hasLabor = draft.lines.some((l) => l.type === 'LABOR');
  const mechanics = options.data?.mechanics ?? [];
  const noMechanic = hasLabor && options.data !== undefined && mechanics.length === 0;
  // El vendedor no puede vender por debajo del costo (repuestos del inventario ni los comprados por fuera); el administrador sí.
  const belowCost = [...checks.values()].some((c) => c && !c.allowed) || (!isAdmin && outsideBelowCost(draft.lines));
  const missing = [...new Set(Object.values(errors))];
  // Con la caja de hoy cerrada la venta se puede seguir armando, pero no registrar (la API también lo rechaza).
  const registerClosed = useSalesRegister().data?.closed ?? false;
  const canSave = missing.length === 0 && !noMechanic && !belowCost && !registerClosed && !create.isPending;

  // Repuestos comprados por fuera: la cuenta de efectivo es la que se ofrece por defecto para la compra.
  const accounts = options.data?.accounts ?? [];
  const hasOutsideParts = draft.lines.some((l) => l.type === 'OUTSIDE_PART');
  const cashAccountId = accounts.find((a) => a.kind === 'CASH')?.id ?? '';

  const patch = (update: Partial<Draft>) => setDraft((d) => ({ ...d, ...update }));

  function save() {
    if (!canSave) return;
    create.mutate(toSaleInput(draft), { onSuccess: (sale) => onSaved(sale) });
  }

  return (
    <Dialog
      title="Venta actual"
      size="xl"
      onClose={onClose}
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-3">
          {confirmingClear ? (
            <div className="flex items-center gap-2 text-sm">
              <span>¿Vaciar toda la venta?</span>
              <button type="button" className="btn btn-ghost" onClick={() => setConfirmingClear(false)}>
                No
              </button>
              <button
                type="button"
                className="btn btn-secondary !border-danger !text-danger"
                onClick={() => {
                  setDraft(EMPTY_DRAFT);
                  setConfirmingClear(false);
                  onClose();
                }}
              >
                Sí, vaciar
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="btn btn-ghost !text-danger"
              onClick={() => setConfirmingClear(true)}
              disabled={draft.lines.length === 0 && draft.payments.length === 0}
            >
              Vaciar venta
            </button>
          )}
          <div className="flex items-center gap-2">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Seguir vendiendo
            </button>
            <button type="button" className="btn btn-primary" onClick={save} disabled={!canSave}>
              {create.isPending ? 'Registrando…' : 'Registrar venta'}
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-6">
        {registerClosed && <RegisterClosedNotice />}
        <Section title="Qué se vende">
          <SaleProductSearch lines={draft.lines} onAdd={onAddProduct} />
          <SaleLines
            lines={draft.lines}
            checks={checks}
            errors={errors}
            accounts={accounts}
            onChange={(key, change) => patch({ lines: updateLine(draft.lines, key, change) })}
            onRemove={(key) => patch({ lines: removeLine(draft.lines, key) })}
          />
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-secondary !min-h-9 text-sm" onClick={() => patch({ lines: addManual(draft.lines, 'LABOR') })}>
              <PlusIcon size={16} /> Mano de obra
            </button>
            <button type="button" className="btn btn-secondary !min-h-9 text-sm" onClick={() => patch({ lines: addManual(draft.lines, 'USED_PART') })}>
              <PlusIcon size={16} /> Repuesto de segunda
            </button>
            <button
              type="button"
              className="btn btn-secondary !min-h-9 text-sm"
              onClick={() => patch({ lines: addManual(draft.lines, 'OUTSIDE_PART', cashAccountId) })}
              title="Un repuesto que se compró por fuera para revenderlo: pide lo que costó y de qué cuenta salió la plata"
            >
              <PlusIcon size={16} /> Repuesto comprado por fuera
            </button>
          </div>
          {hasLabor && mechanics.length > 1 && (
            <div className="max-w-xs">
              <label htmlFor="sale-mechanic" className="mb-1 block text-sm font-semibold">
                Mecánico
              </label>
              <select id="sale-mechanic" className="input" value={draft.mechanicId} onChange={(e) => patch({ mechanicId: e.target.value })}>
                <option value="">{mechanics.find((m) => m.isDefault)?.name ?? 'Predeterminado'} (predeterminado)</option>
                {mechanics
                  .filter((m) => !m.isDefault)
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
              </select>
            </div>
          )}
          {noMechanic && (
            <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
              No hay un mecánico para la mano de obra. Pídele al administrador que lo cree en Configuración › Mecánicos.
            </p>
          )}
        </Section>

        <dl className="space-y-1 rounded-xl bg-surface-2 px-4 py-3 text-sm">
          {totals.partsTotal > 0 && <Row label="Repuestos (100 % del taller)" value={formatCop(totals.partsTotal)} />}
          {totals.laborTotal > 0 && (
            <>
              <Row label="Mano de obra" value={formatCop(totals.laborTotal)} />
              <Row label="· Para el mecánico (50 %)" value={formatCop(totals.mechanicTotal)} />
              <Row label="· Para el taller (50 %)" value={formatCop(totals.shopLaborTotal)} />
            </>
          )}
          <Row label="Total de la venta" value={formatCop(totals.total)} strong />
        </dl>

        <Section title="Dónde se vende">
          <div className="flex flex-wrap gap-4 text-sm" role="radiogroup" aria-label="Dónde se vende">
            <label className="flex items-center gap-2">
              <input type="radio" name="channel" checked={!isMarketplace} onChange={() => patch({ channel: 'SHOP', commission: 0, payments: [] })} /> En la
              tienda
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" name="channel" checked={isMarketplace} onChange={() => patch({ channel: 'MERCADO_LIBRE', payments: [] })} /> Por Mercado Libre
            </label>
          </div>
          {isMarketplace && (
            <div className="space-y-3 rounded-xl border border-line p-3">
              <div>
                <label htmlFor="sale-commission" className="mb-1 block text-sm font-semibold">
                  Comisión que cobra Mercado Libre
                </label>
                <MoneyInput
                  id="sale-commission"
                  className="max-w-48"
                  value={draft.commission > 0 ? String(draft.commission) : ''}
                  onChange={(digits) => patch({ commission: digits === '' ? 0 : Number(digits) })}
                />
                <p className="mt-1 text-xs text-muted">
                  Se descuenta de lo que llega a la cuenta y de la utilidad. La venta se paga completa con una sola cuenta.
                </p>
              </div>
              {totals.total > 0 && (
                <dl className="space-y-1 text-sm">
                  <div className="flex justify-between">
                    <dt className="text-muted">Llega a la cuenta (venta − comisión)</dt>
                    <dd className="tabular font-medium">{formatCop(Math.max(0, totals.total - draft.commission))}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="font-semibold">Utilidad real estimada</dt>
                    <dd className={`tabular font-bold ${real !== null && real < 0 ? 'text-danger' : ''}`}>{real === null ? 'Calculando…' : formatCop(real)}</dd>
                  </div>
                  <p className="text-xs text-muted">Utilidad de los repuestos, repuestos de segunda y mano de obra del taller, menos la comisión.</p>
                </dl>
              )}
            </div>
          )}
        </Section>

        <Section title="Cliente y vehículo">
          <p className="text-xs text-muted">
            Obligatorios con mano de obra (nombre, teléfono, placa y modelo) y cuando queda saldo por pagar (nombre y teléfono). No se guardan fichas de
            clientes: quedan en esta venta para poder buscarla después.
          </p>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={draft.noCustomerData && totals.balance <= 0}
              disabled={totals.balance > 0}
              onChange={(e) => patch({ noCustomerData: e.target.checked })}
            />
            <span>
              <strong>El cliente no dejó datos</strong> — vender sin nombre, teléfono, placa ni modelo
              {totals.balance > 0 && <span className="block text-xs text-muted">Con saldo por pagar (crédito) el nombre y el teléfono son obligatorios.</span>}
            </span>
          </label>
          <SaleCustomerForm
            customer={draft.customer}
            errors={errors}
            needsVehicle={hasLabor}
            needsContact={hasLabor || totals.balance > 0}
            skipped={draft.noCustomerData && totals.balance <= 0}
            onChange={(customer) => patch({ customer })}
          />
        </Section>

        <Section title="Pago">
          {isMarketplace ? (
            <div className="space-y-2">
              <p className="text-sm text-muted">¿En qué cuenta recibe la plata de Mercado Libre?</p>
              <div className="flex flex-wrap gap-2" role="group" aria-label="Cuenta donde llega la plata de Mercado Libre">
                {(options.data?.accounts ?? []).map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    aria-pressed={draft.payments[0]?.accountId === a.id}
                    className={`btn !min-h-9 text-sm ${draft.payments[0]?.accountId === a.id ? 'btn-primary' : 'btn-secondary'}`}
                    onClick={() => patch({ payments: payAllWith(draft.payments, a.id, totals.total) })}
                  >
                    {a.name}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <SalePayments
              accounts={options.data?.accounts ?? []}
              payments={draft.payments}
              total={totals.total}
              balance={totals.balance}
              onPay={(accountId) => patch({ payments: addPayment(draft.payments, accountId, totals.balance) })}
              onAmount={(key, amount) => patch({ payments: updatePayment(draft.payments, key, amount) })}
              onRemove={(key) => patch({ payments: removePayment(draft.payments, key) })}
            />
          )}
          {hasOutsideParts && (
            <p className="rounded-xl border border-line p-3 text-xs text-muted">
              La plata de la compra por fuera baja la cuenta de donde salió y lo que pague el cliente sube la cuenta donde lo pague. Queda registrado en esta
              venta y en los movimientos del día del cierre de caja, con el consecutivo de la venta. No sale en el comprobante del cliente.
            </p>
          )}
        </Section>

        {missing.length > 0 && (
          <div className="rounded-xl border border-line px-4 py-3 text-sm" role="status">
            <p className="font-semibold">Para registrar la venta falta:</p>
            <ul className="mt-1 list-disc pl-5 text-muted">
              {missing.map((message) => (
                <li key={message}>{message}</li>
              ))}
            </ul>
          </div>
        )}
        {belowCost && (
          <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
            Algún repuesto tiene un precio por debajo del costo. Sube el precio para poder registrar la venta.
          </p>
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
