import { useState } from 'react';
import { productName } from '@maxi/shared';
import { createPortal } from 'react-dom';
import { useToast } from '../../components/Toast';
import { formatDateTime, formatInt } from '../../lib/format';
import type { OrderDetail } from '../../lib/types';
import { downloadOrderXlsx } from './downloadOrder';
import { mailtoUrl, requestMessage, whatsappUrl } from './requestText';

/** What the request document shows (a saved order, or a draft that is not saved yet). */
export interface RequestData {
  /** "PED-000001", or "Borrador" while it is not saved. */
  code: string;
  createdAt: string;
  supplierName: string;
  /** The representative at the supplier (shown as "Atención"). */
  contactName?: string | null;
  lines: Array<{ id: string; brand: string; ref: string; category: string; application: string; quantity: number }>;
}

const requestDataOf = (order: OrderDetail): RequestData => ({
  code: order.code,
  createdAt: order.createdAt,
  supplierName: order.supplier.name,
  contactName: order.supplier.contactName,
  lines: order.lines.map((l) => ({ id: l.id, brand: l.brand, ref: l.ref, category: l.category, application: l.application, quantity: l.quantityOrdered })),
});

/** The request as a document: the same markup is shown on screen and printed (browser "Save as PDF"). */
export function RequestDocument({ data, note = '' }: { data: RequestData; note?: string }) {
  const units = data.lines.reduce((sum, l) => sum + l.quantity, 0);
  return (
    <article className="space-y-4 text-black">
      <header className="flex flex-wrap items-end justify-between gap-2 border-b-2 border-black pb-3">
        <div className="space-y-2">
          <img src="/logo-horizontal-color.png" alt="MAXIREPUESTOS" className="h-9 w-auto" />
          <h3 className="text-2xl font-semibold">Solicitud de pedido {data.code}</h3>
        </div>
        <p className="text-sm">{formatDateTime(data.createdAt)}</p>
      </header>
      <p className="text-sm">
        Para: <strong>{data.supplierName}</strong>
        {data.contactName ? ` · Atención: ${data.contactName}` : ''}
      </p>
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="border-b border-black text-xs uppercase tracking-wide">
            <th scope="col" className="py-1.5 pr-2">
              #
            </th>
            <th scope="col" className="py-1.5 pr-2">
              Marca
            </th>
            <th scope="col" className="py-1.5 pr-2">
              Referencia
            </th>
            <th scope="col" className="py-1.5 pr-2">
              Descripción
            </th>
            <th scope="col" className="py-1.5 text-right">
              Cantidad
            </th>
          </tr>
        </thead>
        <tbody>
          {data.lines.map((l, index) => (
            <tr key={l.id} className="border-b border-neutral-300 align-top">
              <td className="py-1.5 pr-2 tabular">{index + 1}</td>
              <td className="py-1.5 pr-2 font-semibold">{l.brand}</td>
              <td className="whitespace-nowrap py-1.5 pr-2 font-semibold">{l.ref}</td>
              <td className="py-1.5 pr-2">{productName(l)}</td>
              <td className="py-1.5 text-right text-base font-semibold tabular">{formatInt(l.quantity)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={4} className="pt-2 text-right text-sm font-semibold">
              Total
            </td>
            <td className="pt-2 text-right text-base font-semibold tabular">{formatInt(units)}</td>
          </tr>
        </tfoot>
      </table>
      {note.trim() && <p className="whitespace-pre-line rounded border border-neutral-300 px-3 py-2 text-sm">{note.trim()}</p>}
      <p className="text-sm">Quedamos atentos a la disponibilidad y el valor. ¡Gracias!</p>
    </article>
  );
}

/** What to send to the supplier: a preview with one-tap ways to send it (WhatsApp, email, print/PDF, copy). */
export function OrderRequest({ order }: { order: OrderDetail }) {
  const [note, setNote] = useState('');
  const toast = useToast();
  const message = requestMessage(order, note);

  async function copy() {
    try {
      await navigator.clipboard.writeText(message);
      toast('success', 'Mensaje copiado. Pégalo en WhatsApp o en el correo.');
    } catch {
      toast('error', 'No se pudo copiar. Selecciona el texto del mensaje y cópialo a mano.');
    }
  }

  return (
    <div className="space-y-4">
      <p className="rounded-xl bg-accent-soft px-3 py-2 text-sm">
        Esta es la solicitud para <strong>{order.supplier.name}</strong>. Revísala y envíala por el medio que prefieras: no necesitas descargar nada.
      </p>

      <div className="flex flex-wrap gap-2" data-tour="request-actions">
        <a className="btn btn-primary" href={whatsappUrl(message, order.supplier.phone)} target="_blank" rel="noopener noreferrer">
          Enviar por WhatsApp
        </a>
        <button type="button" className="btn btn-secondary" onClick={copy}>
          Copiar mensaje
        </button>
        <a className="btn btn-secondary" href={mailtoUrl(order, message)}>
          Enviar por correo
        </a>
        <button type="button" className="btn btn-secondary" onClick={() => window.print()}>
          Imprimir / guardar PDF
        </button>
      </div>

      <div>
        <label htmlFor="request-note" className="mb-1 block text-sm font-semibold">
          Nota para el proveedor <span className="font-normal text-muted">(opcional, no se guarda)</span>
        </label>
        <textarea
          id="request-note"
          className="input min-h-16"
          maxLength={300}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Ej. Necesitamos la entrega antes del viernes."
        />
      </div>

      <div className="rounded-xl border border-line bg-white p-5 shadow-card">
        <RequestDocument data={requestDataOf(order)} note={note} />
      </div>

      <p className="text-xs text-muted">
        ¿Prefieres una hoja de cálculo?{' '}
        <button type="button" className="font-semibold text-accent underline" onClick={() => downloadOrderXlsx(order.id)}>
          Descargar Excel
        </button>
      </p>

      {/* Print copy: the stylesheet hides the rest of the page when printing. */}
      {createPortal(
        <div id="print-root">
          <RequestDocument data={requestDataOf(order)} note={note} />
        </div>,
        document.body,
      )}
    </div>
  );
}
