import { useState } from 'react';
import { OPEN_ORDER_STATUSES, formatCop, supplierOwes } from '@maxi/shared';
import { PartName } from '../../components/PartName';
import { Dialog } from '../../components/Dialog';
import { Tabs } from '../../components/Tabs';
import { dash, formatDateTime, formatInt } from '../../lib/format';
import { useOrder } from '../../lib/queries';
import type { OrderDetail, Product } from '../../lib/types';
import { StockBadge } from '../inventory/StockBadge';
import { CancelOrderDialog, ReceiveOrderDialog } from './OrderConfirmations';
import { OrderRequest } from './OrderRequest';
import { OrderStatusBadge } from './OrderStatusBadge';
import { ProductPicker } from './ProductPicker';

export type OrderTab = 'request' | 'receive';

const ORDER_TABS = [
  { id: 'request', label: 'Solicitud al proveedor' },
  { id: 'receive', label: 'Recepción de mercancía' },
] as const;

function OrderBody({ order, initialTab }: { order: OrderDetail; initialTab?: OrderTab }) {
  // By default a new order opens on the request (what to send); one with goods already received opens on the reception.
  const [tab, setTab] = useState<OrderTab>(initialTab ?? (order.status === 'ORDERED' ? 'request' : 'receive'));
  const [received, setReceived] = useState<Record<string, string>>({});
  // Lines whose rest the supplier will not send (also used for "did not arrive": 0 + closed).
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  // Existing products that arrived without being in the order.
  const [extras, setExtras] = useState<Array<{ product: Product; quantity: string }>>([]);
  const [picking, setPicking] = useState(false);
  const [dialog, setDialog] = useState<'receive' | 'cancel' | null>(null);

  const isOpen = (OPEN_ORDER_STATUSES as readonly string[]).includes(order.status);
  const amountOf = (line: OrderDetail['lines'][number]) => received[line.id] ?? String(line.pending);
  const isRemoved = (line: OrderDetail['lines'][number]) => (closed[line.id] ?? false) && Number(amountOf(line)) === 0;
  const entries = order.lines
    .filter((l) => !l.isClosed)
    .map((l) => ({ lineId: l.id, pending: l.pending, quantity: Number(amountOf(l)), closeRest: closed[l.id] ?? false }));
  // More than ordered is fine (the extra only adds stock); 0 is fine when the line is closed.
  const valid =
    entries.every((e) => Number.isInteger(e.quantity) && e.quantity >= 0 && e.quantity <= 1_000_000) &&
    extras.every((x) => Number.isInteger(Number(x.quantity)) && Number(x.quantity) >= 1);
  const toApply = entries.filter((e) => e.quantity > 0 || e.closeRest);
  const extraEntries = extras.map((x) => ({ product: x.product, quantity: Number(x.quantity) }));

  const markNotArrived = (line: OrderDetail['lines'][number]) => {
    setReceived((r) => ({ ...r, [line.id]: '0' }));
    setClosed((c) => ({ ...c, [line.id]: true }));
  };
  const undoNotArrived = (line: OrderDetail['lines'][number]) => {
    setReceived((r) => Object.fromEntries(Object.entries(r).filter(([id]) => id !== line.id)));
    setClosed((c) => ({ ...c, [line.id]: false }));
  };

  const receiveSection = (
    <div className="space-y-5">
      {isOpen && (
        <p className="rounded-xl bg-accent-soft px-3 py-2 text-sm">
          Escribe lo que realmente llegó de cada producto (puede ser menos o más de lo pedido). Si un producto no llegó, toca <strong>No llegó</strong>; si
          llegó uno que no estaba en el pedido, usa <strong>Agregar un producto</strong>. Luego toca <strong>Recibir mercancía</strong> y confirma.
        </p>
      )}

      <div className="overflow-x-auto rounded-xl border border-line">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead className="bg-surface-2/60 text-xs uppercase tracking-wide text-muted">
            <tr>
              <th scope="col" className="px-3 py-2">
                Producto
              </th>
              <th scope="col" className="px-3 py-2">
                Posición
              </th>
              <th scope="col" className="px-3 py-2">
                Lado
              </th>
              <th scope="col" className="px-3 py-2 text-right">
                Pedido
              </th>
              <th scope="col" className="px-3 py-2 text-right">
                Recibido
              </th>
              <th scope="col" className="px-3 py-2 text-right">
                Falta
              </th>
              {isOpen && (
                <th scope="col" className="px-3 py-2">
                  Llegaron ahora
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {order.lines.map((l) => (
              <tr key={l.id} className="border-t border-line align-top">
                <td className={`px-3 py-2 ${isRemoved(l) ? 'opacity-60' : ''}`}>
                  <PartName category={l.category} application={l.application} brand={l.brand} partRef={l.ref} sku={l.sku} struck={isRemoved(l)} />
                  <span className="mt-1 inline-block">
                    <StockBadge status={l.stockStatus} shortfall={Math.max(l.targetStock - l.stockOnHand, 0)} onOrder={0} />
                  </span>
                </td>
                <td className="whitespace-nowrap px-3 py-2">{dash(l.position)}</td>
                <td className="whitespace-nowrap px-3 py-2">{dash(l.side)}</td>
                <td className="tabular px-3 py-2 text-right">{formatInt(l.quantityOrdered)}</td>
                <td className="tabular px-3 py-2 text-right">{formatInt(l.quantityReceived)}</td>
                <td className="tabular px-3 py-2 text-right font-semibold">{l.isClosed ? '—' : formatInt(l.pending)}</td>
                {isOpen && (
                  <td className="px-3 py-2">
                    {l.isClosed ? (
                      <span className="text-muted">El proveedor no envió el resto</span>
                    ) : isRemoved(l) ? (
                      <div className="space-y-1">
                        <p className="text-xs font-semibold text-warn">No llegó: se quita del pedido</p>
                        <button type="button" className="text-xs font-semibold text-accent underline" onClick={() => undoNotArrived(l)}>
                          Deshacer
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <label className="sr-only" htmlFor={`r-${l.id}`}>
                          Unidades recibidas de {l.brand} {l.ref}
                        </label>
                        <div className="flex items-center gap-2">
                          <input
                            id={`r-${l.id}`}
                            className="input tabular !min-h-9 !w-24"
                            type="number"
                            inputMode="numeric"
                            min={0}
                            step={1}
                            value={amountOf(l)}
                            onChange={(e) => setReceived((r) => ({ ...r, [l.id]: e.target.value }))}
                          />
                          <button
                            type="button"
                            className="btn btn-outline-danger !min-h-9 !px-2 text-xs whitespace-nowrap"
                            onClick={() => markNotArrived(l)}
                            title="Este producto no llegó: se quita del pedido"
                          >
                            No llegó
                          </button>
                        </div>
                        {Number(amountOf(l)) > l.pending && (
                          <p className="text-xs font-semibold text-warn">+{formatInt(Number(amountOf(l)) - l.pending)} de más: solo suma al stock</p>
                        )}
                        {Number(amountOf(l)) < l.pending && Number(amountOf(l)) > 0 && (
                          <label className="flex cursor-pointer items-center gap-2 text-xs">
                            <input
                              type="checkbox"
                              className="h-4 w-4 accent-[var(--color-primary)]"
                              checked={closed[l.id] ?? false}
                              onChange={(e) => setClosed((c) => ({ ...c, [l.id]: e.target.checked }))}
                            />
                            No enviarán el resto ({formatInt(l.pending - Number(amountOf(l)))})
                          </label>
                        )}
                      </div>
                    )}
                  </td>
                )}
              </tr>
            ))}
            {extras.map((x, index) => (
              <tr key={x.product.id} className="border-t border-line bg-accent-soft/40 align-top">
                <td className="px-3 py-2">
                  <PartName
                    category={x.product.category.name}
                    application={x.product.applicationText}
                    brand={x.product.brand.name}
                    partRef={x.product.manufacturerRef}
                    sku={x.product.sku}
                  />
                  <span className="text-xs font-semibold text-accent">Producto agregado al pedido</span>
                </td>
                <td className="whitespace-nowrap px-3 py-2">{dash(x.product.position?.name)}</td>
                <td className="whitespace-nowrap px-3 py-2">{dash(x.product.side?.name)}</td>
                <td className="px-3 py-2 text-right text-muted">—</td>
                <td className="px-3 py-2 text-right text-muted">—</td>
                <td className="px-3 py-2 text-right text-muted">—</td>
                <td className="px-3 py-2">
                  <div className="flex items-center gap-2">
                    <label className="sr-only" htmlFor={`x-${x.product.id}`}>
                      Unidades recibidas de {x.product.brand.name} {x.product.manufacturerRef}
                    </label>
                    <input
                      id={`x-${x.product.id}`}
                      className="input tabular !min-h-9 !w-24"
                      type="number"
                      inputMode="numeric"
                      min={1}
                      step={1}
                      value={x.quantity}
                      onChange={(e) => setExtras((list) => list.map((item, i) => (i === index ? { ...item, quantity: e.target.value } : item)))}
                    />
                    <button
                      type="button"
                      className="btn btn-ghost !min-h-9 !px-2 text-xs"
                      onClick={() => setExtras((list) => list.filter((_, i) => i !== index))}
                    >
                      Quitar
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {isOpen &&
        (picking ? (
          <ProductPicker
            excludeIds={[...order.lines.map((l) => l.productId), ...extras.map((x) => x.product.id)]}
            onPick={(product) => {
              setExtras((list) => [...list, { product, quantity: '1' }]);
              setPicking(false);
            }}
            onClose={() => setPicking(false)}
          />
        ) : (
          <button type="button" className="btn btn-outline-accent" onClick={() => setPicking(true)}>
            Agregar un producto
          </button>
        ))}

      {!valid && isOpen && <p className="text-sm font-medium text-danger">Escribe cantidades enteras (0 o más; los productos agregados, 1 o más).</p>}
      {isOpen && (
        <div className="flex justify-end">
          <button type="button" className="btn btn-ok" onClick={() => setDialog('receive')} disabled={!valid || (toApply.length === 0 && extras.length === 0)}>
            Recibir mercancía
          </button>
        </div>
      )}
    </div>
  );
  return (
    <div className="space-y-5">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-4">
        <div>
          <dt className="text-muted">Proveedor</dt>
          <dd className="font-semibold">{order.supplier.name}</dd>
        </div>
        <div>
          <dt className="text-muted">Estado</dt>
          <dd>
            <OrderStatusBadge status={order.status} />
          </dd>
        </div>
        <div>
          <dt className="text-muted">Creado</dt>
          <dd>{formatDateTime(order.createdAt)}</dd>
        </div>
        <div>
          <dt className="text-muted">Costo aprox.</dt>
          <dd className="tabular font-semibold">{formatCop(order.totals.estimatedCost)}</dd>
        </div>
      </dl>
      {order.notes && <p className="rounded-lg bg-surface-2 px-3 py-2 text-sm">{order.notes}</p>}
      {order.prepaid && <PrepaidNote order={order} prepaid={order.prepaid} />}

      <Tabs tabs={ORDER_TABS} active={tab} onChange={(id) => setTab(id as OrderTab)} label="Secciones del pedido" idPrefix="order" />

      <div role="tabpanel" id={`order-panel-${tab}`} aria-labelledby={`order-tab-${tab}`}>
        {tab === 'request' ? <OrderRequest order={order} /> : receiveSection}
      </div>

      {isOpen && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface-2/50 px-4 py-3">
          <p className="text-sm text-muted">¿Te arrepentiste o hay un error? Puedes cancelar lo que falta por llegar.</p>
          <button type="button" className="btn btn-outline-danger" onClick={() => setDialog('cancel')}>
            Cancelar pedido
          </button>
        </div>
      )}

      {dialog === 'receive' && (
        <ReceiveOrderDialog
          order={order}
          entries={toApply.map((e) => ({ lineId: e.lineId, quantity: e.quantity, closeRest: e.closeRest }))}
          extras={extraEntries}
          onClose={() => setDialog(null)}
          onDone={() => {
            setReceived({});
            setClosed({});
            setExtras([]);
          }}
        />
      )}
      {dialog === 'cancel' && (
        <CancelOrderDialog
          id={order.id}
          code={order.code}
          supplierName={order.supplier.name}
          prepaid={
            order.prepaid && {
              unpaid: order.prepaid.paid === 0,
              anyReceived: order.totals.received > 0,
              // Lo que el proveedor debería devolver si se cancela ahora (todo lo pendiente ya no llegaría).
              owedIfCancelled: supplierOwes({ amount: order.prepaid.amount, paid: order.prepaid.paid, cancelled: true, lines: order.lines }),
            }
          }
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}

/** La factura de un pedido DE CONTADO y, si algo no llegará, lo que el proveedor debe devolver (sin movimientos automáticos). */
function PrepaidNote({ order, prepaid }: { order: OrderDetail; prepaid: NonNullable<OrderDetail['prepaid']> }) {
  const state = prepaid.status === 'PAID' ? 'pagada' : prepaid.paid > 0 ? `con abonos por ${formatCop(prepaid.paid)}` : 'por pagar';
  return (
    <div className="space-y-2">
      <p className="rounded-lg bg-accent-soft px-3 py-2 text-sm">
        <strong>Pedido de contado.</strong> Factura de {formatCop(prepaid.amount)}, {state}. La ves en Cuentas por pagar.
      </p>
      {prepaid.owed > 0 && (
        <p role="status" className="rounded-lg bg-warn-soft px-3 py-2 text-sm text-warn">
          <strong>
            {order.supplier.name} te debe devolver {formatCop(prepaid.owed)}
          </strong>{' '}
          por lo que se pagó y no llegará. La plata no se mueve sola: regístrala en Cierre de caja cuando te la devuelva.
        </p>
      )}
    </div>
  );
}

export function OrderDialog({ orderId, onClose, initialTab }: { orderId: string; onClose: () => void; initialTab?: OrderTab }) {
  const { data, isLoading, isError, error } = useOrder(orderId);
  return (
    <Dialog title={data ? `Pedido ${data.code}` : 'Pedido'} onClose={onClose} size="xl">
      {isLoading && <div className="skeleton h-48 w-full" />}
      {isError && (
        <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
          {error.message}
        </p>
      )}
      {data && <OrderBody order={data} initialTab={initialTab} />}
    </Dialog>
  );
}
