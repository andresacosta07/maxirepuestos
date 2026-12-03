import { useState, type ReactNode } from 'react';
import { SALE_LINE_LABELS, SALE_STATUS_LABELS, formatCop } from '@maxi/shared';
import { Dialog } from '../../components/Dialog';
import { MoneyInput } from '../../components/MoneyInput';
import { useToast } from '../../components/Toast';
import { useUser } from '../../lib/auth';
import { dash, formatDateTime } from '../../lib/format';
import { SaleReceiptDialog } from './SaleReceiptDialog';
import { STATUS_STYLE } from './saleStatus';
import { useAddSalePayment, useSale, useSaleOptions, useSaleProfit, useVoidSale, type SaleDetail } from './salesQueries';

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="text-sm font-medium">{children}</dd>
    </div>
  );
}

function Heading({ children }: { children: ReactNode }) {
  return <h3 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted">{children}</h3>;
}

/** A payment (abono) on a sale that still owes money: pick the account, confirm the amount (by default what is owed). */
function PaymentForm({ sale }: { sale: SaleDetail }) {
  const options = useSaleOptions();
  const add = useAddSalePayment();
  const toast = useToast();
  const [accountId, setAccountId] = useState('');
  const [amount, setAmount] = useState(String(sale.balance));
  const value = Number(amount) || 0;
  const valid = accountId !== '' && value > 0 && value <= sale.balance;

  function submit() {
    if (!valid || add.isPending) return;
    add.mutate(
      { id: sale.id, accountId, amount: value },
      {
        onSuccess: (updated) => {
          toast('success', updated.balance === 0 ? 'Abono registrado: la venta quedó pagada' : 'Abono registrado');
          setAccountId('');
          setAmount(String(updated.balance));
        },
      },
    );
  }

  return (
    <div className="space-y-3 rounded-xl border border-line p-3">
      <Heading>Registrar un abono</Heading>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Cuenta del abono">
        {options.data?.accounts.map((a) => (
          <button
            key={a.id}
            type="button"
            aria-pressed={accountId === a.id}
            onClick={() => setAccountId(a.id)}
            className={`btn !min-h-9 text-sm ${accountId === a.id ? 'btn-primary' : 'btn-secondary'}`}
          >
            {a.name}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor="abono" className="mb-1 block text-xs text-muted">
            Valor del abono (máximo {formatCop(sale.balance)})
          </label>
          <MoneyInput id="abono" className="w-48" value={amount} onChange={setAmount} />
        </div>
        <button type="button" className="btn btn-primary" onClick={submit} disabled={!valid || add.isPending}>
          {add.isPending ? 'Registrando…' : 'Registrar abono'}
        </button>
      </div>
      {value > sale.balance && <p className="text-xs font-medium text-danger">El abono no puede superar el saldo pendiente.</p>}
      {add.isError && (
        <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
          {add.error.message}
        </p>
      )}
    </div>
  );
}

const MOVEMENT_LABELS = { PURCHASE: 'Compra por fuera', RETURN: 'Compra devuelta al proveedor' } as const;

/**
 * La plata que esta venta movió de las cuentas por sus repuestos comprados por fuera: la compra y, si se anuló, su devolución.
 * Es solo para el equipo (aquí y en «Movimientos del día» del cierre de caja); el comprobante del cliente NO lo muestra.
 */
function CashMovements({ movements }: { movements: SaleDetail['cashMovements'] }) {
  if (movements.length === 0) return null;
  return (
    <div>
      <Heading>Movimientos de caja de esta venta</Heading>
      <ul className="divide-y divide-line rounded-xl border border-line" aria-label="Movimientos de caja de esta venta">
        {movements.map((m) => (
          <li key={m.id} className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm ${m.voided ? 'text-muted line-through' : ''}`}>
            <span className="min-w-0">
              <span className="badge mr-2 bg-accent-soft text-accent">{MOVEMENT_LABELS[m.kind]}</span>
              <strong>{m.account}</strong>
              <span className="block text-xs text-muted">{[m.note, m.day].filter(Boolean).join(' · ')}</span>
            </span>
            <span className={`tabular font-semibold ${m.kind === 'PURCHASE' ? 'text-danger' : ''}`}>
              {m.kind === 'PURCHASE' ? '− ' : '+ '}
              {formatCop(m.amount)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Voiding is the correction (administrators only): the parts return to the stock and the sale stays in the history. */
function VoidForm({ sale, onDone }: { sale: SaleDetail; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const voidSale = useVoidSale();
  const toast = useToast();
  const purchases = sale.cashMovements.filter((m) => m.kind === 'PURCHASE' && !m.voided);
  const purchased = purchases.reduce((sum, m) => sum + m.amount, 0);

  if (!open) {
    return (
      <button type="button" className="btn btn-ghost !text-danger" onClick={() => setOpen(true)}>
        Anular venta
      </button>
    );
  }
  return (
    <div className="space-y-2 rounded-xl border border-danger p-3">
      <p className="text-sm">
        Se devolverán los repuestos al stock y la venta quedará anulada (no se borra del historial).
        {sale.paidTotal > 0 && <strong> Hay que devolverle al cliente {formatCop(sale.paidTotal)}.</strong>}
      </p>
      <label htmlFor="void-reason" className="block text-sm font-semibold">
        Motivo de la anulación
      </label>
      <input id="void-reason" className="input" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} data-autofocus />
      {purchases.length > 0 && (
        <p className="text-sm text-muted">
          Esta venta tenía repuestos comprados por fuera ({formatCop(purchased)}): al anularla, esa plata vuelve hoy a la cuenta de donde salió la compra.
        </p>
      )}
      <div className="flex gap-2">
        <button type="button" className="btn btn-ghost" onClick={() => setOpen(false)}>
          No anular
        </button>
        <button
          type="button"
          className="btn btn-secondary !border-danger !text-danger"
          disabled={reason.trim().length < 3 || voidSale.isPending}
          onClick={() =>
            voidSale.mutate(
              { id: sale.id, reason: reason.trim() },
              {
                onSuccess: () => {
                  toast('success', 'Venta anulada');
                  onDone();
                },
              },
            )
          }
        >
          {voidSale.isPending ? 'Anulando…' : 'Sí, anular'}
        </button>
      </div>
      {voidSale.isError && (
        <p role="alert" className="text-sm font-medium text-danger">
          {voidSale.error.message}
        </p>
      )}
    </div>
  );
}

export function SaleDetailDialog({ saleId, onClose }: { saleId: string; onClose: () => void }) {
  const { data: sale, isLoading, isError, error } = useSale(saleId);
  const isAdmin = useUser().role === 'ADMIN';
  const profit = useSaleProfit(saleId, isAdmin);
  const [receipt, setReceipt] = useState(false);

  if (receipt) return <SaleReceiptDialog saleId={saleId} onClose={() => setReceipt(false)} />;

  return (
    <Dialog
      title={sale ? `Venta ${sale.code}` : 'Detalle de la venta'}
      size="xl"
      onClose={onClose}
      toolbar={
        sale && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`badge ${STATUS_STYLE[sale.status]}`}>{SALE_STATUS_LABELS[sale.status]}</span>
              <span className="text-muted">
                {formatDateTime(sale.createdAt)} · Vendedor: {sale.seller}
              </span>
            </div>
            <button type="button" className="btn btn-secondary !min-h-8 !px-3 text-sm" onClick={() => setReceipt(true)}>
              Comprobante
            </button>
          </div>
        )
      }
    >
      {isLoading && <div className="skeleton h-72 w-full" />}
      {isError && (
        <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
          {error.message}
        </p>
      )}
      {sale && (
        <div className="space-y-5">
          {sale.status === 'VOID' && (
            <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger" role="status">
              <strong>Venta anulada</strong> ({sale.voidedAt ? formatDateTime(sale.voidedAt) : ''}). Motivo: {dash(sale.voidReason)}.
              {sale.paidTotal > 0 && ` Se debe devolver al cliente ${formatCop(sale.paidTotal)}.`}
            </p>
          )}

          <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Fact label="Cliente">{dash(sale.customerName)}</Fact>
            <Fact label="Teléfono">{dash(sale.customerPhone)}</Fact>
            <Fact label="Placa">{dash(sale.vehiclePlate)}</Fact>
            <Fact label="Modelo">{dash(sale.vehicleModel)}</Fact>
          </dl>

          <div>
            <Heading>Qué se vendió</Heading>
            <ul className="divide-y divide-line rounded-xl border border-line">
              {sale.lines.map((line) => (
                <li key={line.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                  <span className="flex min-w-0 items-start gap-2">
                    <span className="badge shrink-0 bg-accent-soft text-accent">{SALE_LINE_LABELS[line.type]}</span>
                    <span className="min-w-0">
                      <span className="block font-medium">{line.name}</span>
                      <span className="block text-xs text-muted">
                        {[line.detail, line.type !== 'LABOR' && `${line.quantity} × ${formatCop(line.unitPrice)}`].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                  </span>
                  <span className="tabular font-semibold">{formatCop(line.lineTotal)}</span>
                </li>
              ))}
            </ul>
            <dl className="mt-3 space-y-1 text-sm">
              {sale.laborTotal > 0 && (
                <>
                  <div className="flex justify-between text-muted">
                    <dt>Mano de obra · mecánico {sale.mechanic?.name ?? ''} (50 %)</dt>
                    <dd className="tabular">{formatCop(sale.mechanicTotal)}</dd>
                  </div>
                  <div className="flex justify-between text-muted">
                    <dt>Mano de obra · taller (50 %)</dt>
                    <dd className="tabular">{formatCop(sale.shopLaborTotal)}</dd>
                  </div>
                </>
              )}
              <div className="flex justify-between text-base font-semibold">
                <dt>Total</dt>
                <dd className="tabular">{formatCop(sale.total)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted">Pagado</dt>
                <dd className="tabular">{formatCop(sale.paidTotal)}</dd>
              </div>
              {sale.balance > 0 && sale.status !== 'VOID' && (
                <div className="flex justify-between font-semibold text-warn">
                  <dt>Saldo pendiente</dt>
                  <dd className="tabular">{formatCop(sale.balance)}</dd>
                </div>
              )}
            </dl>
          </div>

          {sale.channel === 'MERCADO_LIBRE' && (
            <p className="rounded-lg bg-surface-2 px-3 py-2">
              <span className="badge mr-2 bg-accent-soft text-accent">Mercado Libre</span>
              Comisión: <strong className="tabular">{formatCop(sale.commission)}</strong> · llegó a la cuenta {formatCop(sale.paidTotal - sale.commission)}
            </p>
          )}
          {isAdmin && profit.data && (
            <div className="rounded-xl border border-line p-3" aria-label="Utilidad real de la venta">
              <Heading>Utilidad real (solo administrador)</Heading>
              <dl className="space-y-1">
                <div className="flex justify-between">
                  <dt className="text-muted">Repuestos (precio − costo)</dt>
                  <dd className="tabular">{formatCop(profit.data.productsProfit)}</dd>
                </div>
                {profit.data.usedParts > 0 && (
                  <div className="flex justify-between">
                    <dt className="text-muted">Repuestos de segunda</dt>
                    <dd className="tabular">{formatCop(profit.data.usedParts)}</dd>
                  </div>
                )}
                {profit.data.outsideParts !== 0 && (
                  <div className="flex justify-between">
                    <dt className="text-muted">Repuestos comprados por fuera (venta − compra)</dt>
                    <dd className="tabular">{formatCop(profit.data.outsideParts)}</dd>
                  </div>
                )}
                {profit.data.laborShop > 0 && (
                  <div className="flex justify-between">
                    <dt className="text-muted">Mano de obra del taller (50 %)</dt>
                    <dd className="tabular">{formatCop(profit.data.laborShop)}</dd>
                  </div>
                )}
                {profit.data.commission > 0 && (
                  <div className="flex justify-between">
                    <dt className="text-muted">Comisión de Mercado Libre</dt>
                    <dd className="tabular">− {formatCop(profit.data.commission)}</dd>
                  </div>
                )}
                <div className="flex justify-between border-t border-line pt-1 font-semibold">
                  <dt>Utilidad real</dt>
                  <dd className="tabular">{formatCop(profit.data.real)}</dd>
                </div>
              </dl>
            </div>
          )}

          <div>
            <Heading>Pagos</Heading>
            {sale.payments.length === 0 ? (
              <p className="text-sm text-muted">Aún no se ha recibido ningún pago.</p>
            ) : (
              <ul className="divide-y divide-line rounded-xl border border-line">
                {sale.payments.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                    <span>
                      <strong>{p.account.name}</strong>{' '}
                      <span className="text-muted">
                        · {formatDateTime(p.createdAt)} · {p.user}
                      </span>
                    </span>
                    <span className="tabular font-semibold">{formatCop(p.amount)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <CashMovements movements={sale.cashMovements} />

          {sale.status === 'OPEN' && <PaymentForm sale={sale} />}
          {isAdmin && sale.status !== 'VOID' && <VoidForm sale={sale} onDone={() => undefined} />}
        </div>
      )}
    </Dialog>
  );
}
