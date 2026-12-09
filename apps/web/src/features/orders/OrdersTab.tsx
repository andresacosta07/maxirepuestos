import { useState } from 'react';
import { OPEN_ORDER_STATUSES, formatCop } from '@maxi/shared';
import { ClipboardIcon } from '../../components/Icons';
import { Pager } from '../../components/Pager';
import { formatDateTime, formatInt } from '../../lib/format';
import { useOrders } from '../../lib/queries';
import { usePageFor } from '../../lib/usePageFor';
import type { OrderSummary } from '../../lib/types';
import { CancelOrderDialog } from './OrderConfirmations';
import { OrderDialog, type OrderTab } from './OrderDialog';
import { OrderStatusBadge } from './OrderStatusBadge';

export function OrdersTab() {
  const [openOnly, setOpenOnly] = useState(true);
  const [selected, setSelected] = useState<{ id: string; tab?: OrderTab } | null>(null);
  const [cancelling, setCancelling] = useState<OrderSummary | null>(null);
  const [page, setPage] = usePageFor(String(openOnly));
  const orders = useOrders(openOnly, page);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-muted">
          Aquí ves los pedidos que ya hiciste. Ábrelos para volver a enviar la solicitud al proveedor o registrar lo que llegó.
        </p>
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <input type="checkbox" className="h-4 w-4 accent-[var(--color-primary)]" checked={openOnly} onChange={(e) => setOpenOnly(e.target.checked)} />
          Solo los que faltan por llegar
        </label>
      </div>

      {orders.isPending && <div className="skeleton h-40 w-full" />}
      {orders.isError && (
        <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
          {orders.error.message}
        </p>
      )}

      {orders.data && orders.data.items.length === 0 && (
        <div className="card flex flex-col items-center gap-3 px-6 py-14 text-center">
          <span className="grid h-14 w-14 place-items-center rounded-2xl bg-accent-soft text-accent">
            <ClipboardIcon size={28} />
          </span>
          <h3 className="text-lg font-semibold">{openOnly ? 'No hay pedidos pendientes' : 'Aún no has hecho pedidos'}</h3>
          <p className="max-w-sm text-sm text-muted">Crea uno desde la pestaña «Por pedir».</p>
        </div>
      )}

      {orders.data && orders.data.items.length > 0 && (
        <div className="card overflow-x-auto" data-tour="orders-list">
          <table className="w-full min-w-[720px] text-left text-sm">
            <caption className="sr-only">Pedidos a proveedores</caption>
            <thead className="text-xs uppercase tracking-wide text-muted">
              <tr>
                <th scope="col" className="px-4 py-3">
                  Pedido
                </th>
                <th scope="col" className="px-4 py-3">
                  Proveedor
                </th>
                <th scope="col" className="px-4 py-3">
                  Fecha
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  Llegaron
                </th>
                <th scope="col" className="px-4 py-3">
                  Estado
                </th>
                <th scope="col" className="px-4 py-3 text-right">
                  <span className="sr-only">Acciones</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {orders.data.items.map((o) => (
                <tr key={o.id} className="border-t border-line transition-colors hover:bg-accent-soft">
                  <td className="px-4 py-3 font-mono text-xs">{o.code}</td>
                  <td className="px-4 py-3 font-semibold">{o.supplier.name}</td>
                  <td className="px-4 py-3 text-muted">{formatDateTime(o.createdAt)}</td>
                  <td className="tabular px-4 py-3 text-right">
                    {formatInt(o.unitsReceived)} de {formatInt(o.unitsOrdered)} <span className="text-xs text-muted">({o.lineCount} productos)</span>
                  </td>
                  <td className="px-4 py-3">
                    <OrderStatusBadge status={o.status} />
                    {o.supplierOwes > 0 && (
                      <span
                        className="mt-1 block text-xs font-semibold text-warn"
                        title="Pedido pagado de contado: lo que no llegó lo debe devolver el proveedor"
                      >
                        Te debe devolver {formatCop(o.supplierOwes)}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-2">
                      <button type="button" className="btn btn-outline-accent !min-h-9" onClick={() => setSelected({ id: o.id })}>
                        Detalle
                      </button>
                      {(OPEN_ORDER_STATUSES as readonly string[]).includes(o.status) && (
                        <>
                          <button type="button" className="btn btn-outline-ok !min-h-9" onClick={() => setSelected({ id: o.id, tab: 'receive' })}>
                            Recibir
                          </button>
                          <button type="button" className="btn btn-outline-danger !min-h-9" onClick={() => setCancelling(o)}>
                            Cancelar
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <Pager data={orders.data} onPage={setPage} />
        </div>
      )}

      {selected && <OrderDialog orderId={selected.id} initialTab={selected.tab} onClose={() => setSelected(null)} />}
      {cancelling && (
        <CancelOrderDialog id={cancelling.id} code={cancelling.code} supplierName={cancelling.supplier.name} onClose={() => setCancelling(null)} />
      )}
    </div>
  );
}
