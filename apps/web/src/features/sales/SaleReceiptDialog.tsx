import { useState } from 'react';
import { buildReceipt } from '@maxi/shared';
import { Dialog } from '../../components/Dialog';
import { useToast } from '../../components/Toast';
import { ReceiptPaper } from './ReceiptPaper';
import { downloadReceipt, sendReceiptByWhatsapp } from './receiptActions';
import { useSale } from './salesQueries';

/**
 * Receipt preview. The PDF is only made when asked for (download or WhatsApp) and is never stored.
 * The preview is just the screen: nothing is printed or saved by opening it.
 */
export function SaleReceiptDialog({ saleId, onClose }: { saleId: string; onClose: () => void }) {
  const { data: sale, isLoading, isError, error } = useSale(saleId);
  const toast = useToast();
  const [busy, setBusy] = useState<'pdf' | 'whatsapp' | null>(null);
  const [phone, setPhone] = useState('');
  const [problem, setProblem] = useState<string | null>(null);

  const targetPhone = sale?.customerPhone ?? phone;

  async function run(kind: 'pdf' | 'whatsapp') {
    if (!sale || busy) return;
    setBusy(kind);
    setProblem(null);
    try {
      if (kind === 'pdf') {
        await downloadReceipt(sale);
        toast('success', `PDF ${sale.code} descargado`);
      } else {
        const result = await sendReceiptByWhatsapp(sale, targetPhone);
        if (result === 'manual') toast('success', 'PDF descargado. En WhatsApp toca el clip y adjúntalo (está en Descargas).');
        else if (result === 'shared') toast('success', 'Comprobante compartido');
      }
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'No se pudo completar la operación.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <Dialog
      title={sale ? `Comprobante ${sale.code}` : 'Comprobante de venta'}
      size="xl"
      onClose={onClose}
      footer={
        sale && (
          <div className="flex w-full flex-wrap items-center justify-between gap-3">
            <p className="max-w-md text-xs text-muted">El PDF se genera solo cuando lo pides y no se guarda en el sistema.</p>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className="btn btn-secondary" onClick={() => void run('pdf')} disabled={busy !== null}>
                {busy === 'pdf' ? 'Generando…' : 'Descargar PDF'}
              </button>
              <button type="button" className="btn btn-primary" onClick={() => void run('whatsapp')} disabled={busy !== null}>
                {busy === 'whatsapp' ? 'Preparando…' : 'Enviar por WhatsApp'}
              </button>
            </div>
          </div>
        )
      }
    >
      {isLoading && <div className="skeleton mx-auto h-[28rem] w-full max-w-[470px]" />}
      {isError && (
        <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
          {error.message}
        </p>
      )}
      {sale && (
        <div className="space-y-4">
          {!sale.customerPhone && (
            <div className="mx-auto max-w-[470px]">
              <label htmlFor="receipt-phone" className="mb-1 block text-sm font-semibold">
                Número de WhatsApp del cliente (opcional)
              </label>
              <input
                id="receipt-phone"
                className="input"
                inputMode="tel"
                placeholder="Ej. 300 123 4567"
                value={phone}
                maxLength={20}
                onChange={(e) => setPhone(e.target.value)}
              />
              <p className="mt-1 text-xs text-muted">Esta venta no tiene teléfono. Si lo dejas vacío, WhatsApp te deja elegir el contacto.</p>
            </div>
          )}
          {problem && (
            <p role="alert" className="mx-auto max-w-[470px] rounded-lg bg-danger-soft px-3 py-2 text-sm font-medium text-danger">
              {problem}
            </p>
          )}
          <ReceiptPaper model={buildReceipt(sale)} />
        </div>
      )}
    </Dialog>
  );
}
