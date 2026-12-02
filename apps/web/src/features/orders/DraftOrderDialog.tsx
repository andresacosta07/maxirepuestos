import { Dialog } from '../../components/Dialog';
import { formatInt } from '../../lib/format';
import { useCreateOrder } from '../../lib/queries';
import type { OrderDetail } from '../../lib/types';
import { RequestDocument } from './OrderRequest';

export interface OrderDraft {
  supplierId: string;
  supplierName: string;
  lines: Array<{ productId: string; brand: string; ref: string; category: string; application: string; quantity: number }>;
}

interface Props {
  draft: OrderDraft;
  onClose: () => void;
  /** Called once the order is saved (the screen then offers the ways to send it). */
  onSaved: (order: OrderDetail) => void;
}

/** The request before it exists: nothing is saved until the person confirms, so they can still back out. */
export function DraftOrderDialog({ draft, onClose, onSaved }: Props) {
  const create = useCreateOrder();
  const units = draft.lines.reduce((sum, l) => sum + l.quantity, 0);

  function confirm() {
    if (create.isPending) return; // a second click must never create a second order
    create.mutate({ supplierId: draft.supplierId, lines: draft.lines.map((l) => ({ productId: l.productId, quantity: l.quantity })) }, { onSuccess: onSaved });
  }

  const footer = (
    <>
      <button type="button" className="btn btn-ghost" onClick={onClose} disabled={create.isPending}>
        Cancelar, no hacer el pedido
      </button>
      <button type="button" className="btn btn-primary" onClick={confirm} disabled={create.isPending}>
        {create.isPending ? 'Guardando…' : 'Confirmar y guardar el pedido'}
      </button>
    </>
  );

  return (
    <Dialog title="Revisa el pedido" onClose={onClose} footer={footer}>
      <div className="space-y-4">
        <p className="rounded-xl bg-warn-soft px-3 py-2 text-sm text-warn">
          <strong>Todavía no se ha guardado nada.</strong> Revisa los {formatInt(draft.lines.length)} productos ({formatInt(units)} unidades). Si todo está
          bien, confirma; después podrás enviarlo por WhatsApp, correo o imprimirlo.
        </p>
        <div className="rounded-xl border border-line bg-white p-5 shadow-card">
          <RequestDocument
            data={{
              code: 'Borrador',
              createdAt: new Date().toISOString(),
              supplierName: draft.supplierName,
              lines: draft.lines.map((l) => ({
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
        {create.isError && (
          <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
            {create.error.message}
          </p>
        )}
      </div>
    </Dialog>
  );
}
