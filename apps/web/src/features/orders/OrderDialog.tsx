import { useState } from 'react';
import { OPEN_ORDER_STATUSES, formatCop, invoiceTotals, supplierOwes, unitCostSteps } from '@maxi/shared';
import { MoneyInput } from '../../components/MoneyInput';
import { PartName } from '../../components/PartName';
import { Dialog } from '../../components/Dialog';
import { Tabs } from '../../components/Tabs';
import { dash, formatDateTime, formatInt, formatPct } from '../../lib/format';
import { useOrder, useRules } from '../../lib/queries';
import type { OrderDetail, Product } from '../../lib/types';
import { arrivalMessage, arrivalPreview, type ArrivalItem } from './arrivalPrice';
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

  // Precio bruto por unidad de la factura (lotes, 2026-12-11): por línea (id) y por producto agregado (`x:` + id).
  const [costs, setCosts] = useState<Record<string, string>>({});
  // Flete de la factura, sin IVA (vacío = no cobraron flete).
  const [freight, setFreight] = useState('');
  const rules = useRules();

  const isOpen = (OPEN_ORDER_STATUSES as readonly string[]).includes(order.status);
  const amountOf = (line: OrderDetail['lines'][number]) => received[line.id] ?? String(line.pending);
  const isRemoved = (line: OrderDetail['lines'][number]) => (closed[line.id] ?? false) && Number(amountOf(line)) === 0;
  // Por defecto, el precio bruto con el que se pidió (o el actual del producto).
  const costOfLine = (line: OrderDetail['lines'][number]) => costs[line.id] ?? digitsOf(line.unitCost ?? line.currentCostGross);
  const costOfExtra = (product: Product) => costs[`x:${product.id}`] ?? digitsOf(product.costGross);
  const lineItem = (l: OrderDetail['lines'][number]): ArrivalItem => ({
    supplierId: l.productSupplierId,
    categoryId: l.categoryId,
    ownMarginPct: l.ownMarginPct,
    currentCostGross: l.currentCostGross,
    salePrice: l.salePrice,
    stockOnHand: l.stockOnHand,
  });
  const extraItem = (p: Product): ArrivalItem => ({
    supplierId: p.supplier?.id ?? null,
    categoryId: p.category.id,
    ownMarginPct: p.ownMarginPct,
    currentCostGross: p.costGross,
    salePrice: p.salePrice,
    stockOnHand: p.stockOnHand,
  });
  const entries = order.lines
    .filter((l) => !l.isClosed)
    .map((l) => ({
      lineId: l.id,
      pending: l.pending,
      quantity: Number(amountOf(l)),
      closeRest: closed[l.id] ?? false,
      cost: costOfLine(l),
      item: lineItem(l),
    }));
  const extraRows = extras.map((x) => ({ product: x.product, quantity: Number(x.quantity), cost: costOfExtra(x.product), item: extraItem(x.product) }));
  // More than ordered is fine (the extra only adds stock); 0 is fine when the line is closed. The gross price: empty or > 0.
  const costOk = (cost: string) => cost === '' || Number(cost) > 0;
  const valid =
    entries.every((e) => Number.isInteger(e.quantity) && e.quantity >= 0 && e.quantity <= 1_000_000 && (e.quantity === 0 || costOk(e.cost))) &&
    extraRows.every((x) => Number.isInteger(x.quantity) && x.quantity >= 1 && costOk(x.cost));
  const toApply = entries.filter((e) => e.quantity > 0 || e.closeRest);
  // Lo que se le avisa a la persona: qué pasa con el precio de cada producto y cuánto vale lo que llega (con IVA, sin flete).
  const previewOf = (cost: string, item: ArrivalItem) => (cost === '' ? null : arrivalPreview(rules.data, item, Number(cost)));
  const arriving = [...toApply.filter((e) => e.quantity > 0), ...extraRows];
  // La factura del proveedor con lo que llega (como la de ABIN): bruto, descuento, subtotal, flete, IVA y total.
  const ivaPct = rules.data?.general?.ivaPct ?? 0;
  const freightValue = freight === '' ? 0 : Number(freight);
  const invoice = invoiceTotals(
    arriving.flatMap((e) => {
      const preview = previewOf(e.cost, e.item);
      return preview ? [{ quantity: e.quantity, costGross: Number(e.cost), discountPct: preview.discountPct }] : [];
    }),
    freightValue,
    ivaPct,
  );
  const noteOf = (cost: string, item: ArrivalItem) => {
    const preview = previewOf(cost, item);
    if (!preview) return null;
    const steps = unitCostSteps(Number(cost), preview.discountPct, preview.ivaPct);
    // Por unidad: descuento, neto, IVA y costo con IVA (lo que realmente cuesta), como renglón de la factura.
    const breakdown = `${preview.discountPct > 0 ? `Desc. ${formatPct(preview.discountPct)}: −${formatCop(steps.discount)} · ` : ''}Neto ${formatCop(steps.net)} · IVA ${formatPct(preview.ivaPct)}: ${formatCop(steps.iva)} · Con IVA ${formatCop(steps.withIva)} c/u`;
    return { text: arrivalMessage(preview, item), breakdown, changes: preview.effect !== 'same' };
  };
  const extraEntries = extraRows.map((x) => ({
    product: x.product,
    quantity: x.quantity,
    costGross: x.cost === '' ? undefined : Number(x.cost),
    note: noteOf(x.cost, x.item)?.text,
  }));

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
          Escribe lo que realmente llegó de cada producto (puede ser menos o más de lo pedido) y su <strong>precio bruto</strong> (el «valor unitario» de la
          factura, antes del descuento). Si un producto no llegó, toca <strong>No llegó</strong>; si llegó uno que no estaba en el pedido, usa{' '}
          <strong>Agregar un producto</strong>. Luego toca <strong>Recibir mercancía</strong> y confirma.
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
              {isOpen && (
                <th scope="col" className="px-3 py-2">
                  Precio bruto (factura)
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
                {isOpen && (
                  <td className="px-3 py-2">
                    {!l.isClosed && !isRemoved(l) && Number(amountOf(l)) > 0 && (
                      <ArrivalCost
                        id={`c-${l.id}`}
                        label={`Precio bruto de ${l.brand} ${l.ref}`}
                        value={costOfLine(l)}
                        onChange={(v) => setCosts((c) => ({ ...c, [l.id]: v }))}
                        note={noteOf(costOfLine(l), lineItem(l))}
                      />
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
                <td className="px-3 py-2">
                  <ArrivalCost
                    id={`xc-${x.product.id}`}
                    label={`Precio bruto de ${x.product.brand.name} ${x.product.manufacturerRef}`}
                    value={costOfExtra(x.product)}
                    onChange={(v) => setCosts((c) => ({ ...c, [`x:${x.product.id}`]: v }))}
                    note={noteOf(costOfExtra(x.product), extraItem(x.product))}
                  />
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

      {!valid && isOpen && (
        <p className="text-sm font-medium text-danger">
          Escribe cantidades enteras (0 o más; los productos agregados, 1 o más) y un precio bruto mayor a $ 0 en lo que llegó.
        </p>
      )}
      {isOpen && arriving.length > 0 && (
        <div className="grid gap-4 rounded-xl border border-line p-4 sm:grid-cols-2">
          <div>
            <label htmlFor="r-freight" className="mb-1 block text-sm font-semibold">
              Flete <span className="font-normal text-muted">(sin IVA, como viene en la factura)</span>
            </label>
            <MoneyInput id="r-freight" className="sm:!w-48" value={freight} onChange={setFreight} placeholder="Sin flete" />
            <p className="mt-1 text-xs text-muted">
              Si no cobraron flete, déjalo vacío. El flete paga IVA.{' '}
              {order.prepaid ? (
                <>
                  Como el pedido es de contado, ya va en lo que se pagó: no se crea otra factura y se resta de la utilidad del{' '}
                  <strong>día en que se pagó el pedido</strong>.
                </>
              ) : (
                <>
                  Se suma a la factura del proveedor y se resta de la utilidad el <strong>día en que pagues esa factura</strong>.
                </>
              )}
            </p>
          </div>
          <dl className="tabular text-sm" aria-label="Total de la factura">
            <InvoiceRow label="Valor bruto" value={invoice.gross} />
            <InvoiceRow label="Descuento" value={-invoice.discount} />
            <InvoiceRow label="Subtotal" value={invoice.subtotal} />
            <InvoiceRow label="Flete" value={invoice.freight} />
            <InvoiceRow label={`IVA ${formatPct(ivaPct)}`} value={invoice.iva} />
            <div className="mt-1 flex justify-between border-t border-line pt-1 text-base font-semibold">
              <dt>Total</dt>
              <dd>{formatCop(invoice.total)}</dd>
            </div>
            <p className="mt-1 text-xs text-muted">Compáralo con el total de la factura del proveedor antes de confirmar.</p>
          </dl>
        </div>
      )}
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
          entries={toApply.map((e) => ({
            lineId: e.lineId,
            quantity: e.quantity,
            closeRest: e.closeRest,
            costGross: e.quantity > 0 && e.cost !== '' ? Number(e.cost) : undefined,
            note: e.quantity > 0 ? noteOf(e.cost, e.item)?.text : undefined,
          }))}
          extras={extraEntries}
          freight={freightValue}
          invoiceTotal={invoice.total}
          onClose={() => setDialog(null)}
          onDone={() => {
            setReceived({});
            setClosed({});
            setExtras([]);
            setCosts({});
            setFreight('');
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

function InvoiceRow({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-muted">{label}</dt>
      <dd>{value < 0 ? `−${formatCop(-value)}` : formatCop(value)}</dd>
    </div>
  );
}

/** Solo los dígitos de un valor en pesos (vacío si no hay). */
const digitsOf = (value: number | null): string => (value === null ? '' : String(value));

/** El precio bruto de la factura de un producto que llegó y el aviso de qué pasará con su precio de venta. */
function ArrivalCost({
  id,
  label,
  value,
  onChange,
  note,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (digits: string) => void;
  note: { text: string; breakdown: string; changes: boolean } | null;
}) {
  return (
    <div className="max-w-[28rem] space-y-1">
      <label className="sr-only" htmlFor={id}>
        {label}
      </label>
      <MoneyInput id={id} className="!min-h-9 !w-36" value={value} onChange={onChange} />
      {note && <p className="tabular text-xs text-muted">{note.breakdown}</p>}
      {note && <p className={`text-xs ${note.changes ? 'font-semibold text-warn' : 'text-muted'}`}>{note.text}</p>}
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
    <Dialog title={data ? `Pedido ${data.code}` : 'Pedido'} onClose={onClose} size="screen">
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
