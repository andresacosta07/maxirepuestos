import { formatCop } from '@maxi/shared';
import { PartName } from '../../components/PartName';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { useToast } from '../../components/Toast';
import { formatInt } from '../../lib/format';
import { useCancelOrder, useReceiveOrder } from '../../lib/queries';
import type { OrderDetail, Product } from '../../lib/types';

interface CancelProps {
  id: string;
  code: string;
  supplierName: string;
  /** Pedido de contado: qué pasa con su factura al cancelar. */
  prepaid?: { unpaid: boolean; anyReceived: boolean; owedIfCancelled: number } | null;
  onClose: () => void;
  onDone?: () => void;
}

/** Confirmation before cancelling: what is still to arrive goes back to "Por pedir" (low stock). */
export function CancelOrderDialog({ id, code, supplierName, prepaid, onClose, onDone }: CancelProps) {
  const cancel = useCancelOrder();
  const toast = useToast();

  function confirm() {
    cancel.mutate(id, {
      onSuccess: () => {
        toast('success', `Pedido ${code} cancelado. Lo que faltaba por llegar vuelve a «Por pedir».`);
        onClose();
        onDone?.();
      },
    });
  }

  return (
    <ConfirmDialog
      title={`¿Cancelar el pedido ${code}?`}
      confirmLabel="Sí, cancelar el pedido"
      cancelLabel="No, mantenerlo"
      pending={cancel.isPending}
      error={cancel.isError ? cancel.error.message : null}
      onConfirm={confirm}
      onClose={onClose}
    >
      <p>
        Vas a cancelar el pedido <strong>{code}</strong> de <strong>{supplierName}</strong>.
      </p>
      <ul className="list-disc space-y-1 pl-5 text-muted">
        <li>El stock no cambia: no había llegado nada (o lo que ya llegó se conserva).</li>
        <li>
          Los productos que faltaban por llegar dejan de estar «Pedido realizado» y vuelven a aparecer en «Por pedir» con su estado de stock (agotado o stock
          bajo).
        </li>
        {prepaid?.unpaid && !prepaid.anyReceived && <li>Su factura de contado no tiene pagos: se anula sola.</li>}
        {prepaid && prepaid.owedIfCancelled > 0 && (
          <li className="font-semibold text-warn">
            Ya se le pagó: {supplierName} te deberá devolver {formatCop(prepaid.owedIfCancelled)}. La plata no se mueve sola; regístrala cuando te la devuelva.
          </li>
        )}
        <li>Esta acción no se puede deshacer.</li>
      </ul>
    </ConfirmDialog>
  );
}

/** El precio bruto con que llega un producto y qué pasará con su precio de venta. */
function ArrivalNote({ costGross, note }: { costGross?: number; note?: string }) {
  if (costGross === undefined) return null;
  return (
    <span className="block text-xs text-muted">
      Precio bruto {formatCop(costGross)}
      {note && <span className="block font-semibold text-warn">{note}</span>}
    </span>
  );
}

interface ReceiveProps {
  order: OrderDetail;
  /** What arrived per order line (0 is allowed with `closeRest`). */
  /** `costGross` = precio bruto de la factura; `note` = qué pasará con el precio de venta (lotes, 2026-12-11). */
  entries: Array<{ lineId: string; quantity: number; closeRest?: boolean; costGross?: number; note?: string }>;
  /** Existing products that arrived without being in the order. */
  extras?: Array<{
    product: Pick<Product, 'id' | 'brand' | 'category' | 'manufacturerRef' | 'applicationText' | 'stockOnHand'>;
    quantity: number;
    costGross?: number;
    note?: string;
  }>;
  /** Flete de la factura, sin IVA (0 = no cobraron), y el total de la factura con lo que llega. */
  freight?: number;
  invoiceTotal?: number;
  onClose: () => void;
  onDone?: () => void;
}

/** Confirmation before registering the arrival: it adds those units to the stock of each product. */
export function ReceiveOrderDialog({ order, entries, extras = [], freight = 0, invoiceTotal, onClose, onDone }: ReceiveProps) {
  const receive = useReceiveOrder();
  const toast = useToast();
  const rows = entries.flatMap((e) => {
    const line = order.lines.find((l) => l.id === e.lineId);
    return line ? [{ line, quantity: e.quantity, closeRest: e.closeRest ?? false, costGross: e.costGross, note: e.note }] : [];
  });
  const units = rows.reduce((sum, r) => sum + r.quantity, 0) + extras.reduce((sum, x) => sum + x.quantity, 0);
  const withStock = rows.filter((r) => r.quantity > 0).length + extras.length;
  const closing = rows.filter((r) => r.closeRest).length;
  const notArrived = rows.filter((r) => r.closeRest && r.quantity === 0).length;

  function confirm() {
    receive.mutate(
      {
        id: order.id,
        lines: entries.map((e) => ({ lineId: e.lineId, quantity: e.quantity, closeRest: e.closeRest ?? false, costGross: e.costGross })),
        extraLines: extras.map((x) => ({ productId: x.product.id, quantity: x.quantity, costGross: x.costGross })),
        freight,
      },
      {
        onSuccess: (updated) => {
          const text =
            updated.status === 'RECEIVED'
              ? `Pedido ${updated.code} cerrado como recibido. El stock ya se actualizó.`
              : updated.status === 'CANCELLED'
                ? `Pedido ${updated.code} cerrado: no llegó nada.`
                : 'Entrada registrada. El pedido sigue abierto por lo que falta.';
          toast('success', text);
          onClose();
          onDone?.();
        },
      },
    );
  }

  return (
    <ConfirmDialog
      title={`¿Recibir el pedido ${order.code}?`}
      confirmLabel="Sí, confirmar"
      tone="ok"
      pending={receive.isPending}
      disabled={rows.length === 0 && extras.length === 0}
      error={receive.isError ? receive.error.message : null}
      onConfirm={confirm}
      onClose={onClose}
    >
      <p>
        {units > 0 ? (
          <>
            Se {units === 1 ? 'sumará' : 'sumarán'}{' '}
            <strong>
              {formatInt(units)} {units === 1 ? 'unidad' : 'unidades'}
            </strong>{' '}
            al stock de {withStock} {withStock === 1 ? 'producto' : 'productos'}. Queda registrado en el historial de movimientos.
          </>
        ) : (
          'No se suma nada al stock.'
        )}
        {notArrived > 0 && ` ${notArrived} ${notArrived === 1 ? 'producto no llegó y se quita' : 'productos no llegaron y se quitan'} del pedido.`}
        {closing > notArrived &&
          ` ${closing - notArrived} ${closing - notArrived === 1 ? 'producto queda cerrado' : 'productos quedan cerrados'}: el proveedor no enviará el resto.`}
        {extras.length > 0 &&
          ` Se ${extras.length === 1 ? 'agrega 1 producto' : `agregan ${extras.length} productos`} que no estaba${extras.length === 1 ? '' : 'n'} en el pedido.`}
      </p>
      <ul className="max-h-56 divide-y divide-line overflow-y-auto rounded-xl border border-line">
        {rows.map(({ line, quantity, closeRest, costGross, note }) => (
          <li key={line.id} className="flex items-center justify-between gap-3 px-3 py-2">
            <span className="min-w-0">
              <PartName category={line.category} application={line.application} brand={line.brand} partRef={line.ref} />
              {closeRest && quantity === 0 && <span className="text-xs font-semibold text-warn">No llegó: se quita del pedido</span>}
              {closeRest && quantity > 0 && (
                <span className="text-xs font-semibold text-warn">
                  No enviarán el resto{line.pending - quantity > 0 ? ` (${formatInt(line.pending - quantity)})` : ''}
                </span>
              )}
              {quantity > line.pending && (
                <span className="block text-xs font-semibold text-warn">{formatInt(quantity - line.pending)} de más: solo suma al stock</span>
              )}
              <ArrivalNote costGross={costGross} note={note} />
            </span>
            <span className="tabular shrink-0 text-right">
              <span className={`font-semibold ${quantity > 0 ? 'text-ok' : 'text-muted'}`}>+{formatInt(quantity)}</span>
              <span className="block text-xs text-muted">
                {formatInt(line.stockOnHand)} → {formatInt(line.stockOnHand + quantity)}
              </span>
            </span>
          </li>
        ))}
        {extras.map(({ product, quantity, costGross, note }) => (
          <li key={product.id} className="flex items-center justify-between gap-3 bg-accent-soft/40 px-3 py-2">
            <span className="min-w-0">
              <PartName category={product.category.name} application={product.applicationText} brand={product.brand.name} partRef={product.manufacturerRef} />
              <span className="text-xs font-semibold text-accent">Producto agregado al pedido</span>
              <ArrivalNote costGross={costGross} note={note} />
            </span>
            <span className="tabular shrink-0 text-right">
              <span className="font-semibold text-ok">+{formatInt(quantity)}</span>
              <span className="block text-xs text-muted">
                {formatInt(product.stockOnHand)} → {formatInt(product.stockOnHand + quantity)}
              </span>
            </span>
          </li>
        ))}
      </ul>
      {invoiceTotal !== undefined && invoiceTotal > 0 && (
        <p>
          Factura del proveedor: <strong className="tabular">{formatCop(invoiceTotal)}</strong>
          {freight > 0 ? (
            <>
              {' '}
              (incluye flete de {formatCop(freight)} más su IVA, que se resta de la utilidad{' '}
              {order.prepaid ? (
                <>
                  del <strong>día en que se pagó el pedido de contado</strong>; no se crea otra factura)
                </>
              ) : (
                <>
                  el <strong>día en que pagues la factura</strong>)
                </>
              )}
              .
            </>
          ) : (
            ' (sin flete).'
          )}
        </p>
      )}
      <p className="text-muted">Esta acción no se puede deshacer (si te equivocas, se corrige con un ajuste de stock).</p>
    </ConfirmDialog>
  );
}
