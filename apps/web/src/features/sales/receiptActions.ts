import { receiptFileName, receiptMessage, type ReceiptSale } from '@maxi/shared';
import { downloadBlob } from '../../lib/api';
import { whatsappUrl } from '../orders/requestText';

/** The PDF is made by the API at this very moment (it is never stored): nothing accumulates in the database or on disk. */
export async function fetchReceiptPdf(saleId: string): Promise<Blob> {
  let response: Response;
  try {
    response = await fetch(`/api/sales/${saleId}/receipt.pdf?download=1`);
  } catch {
    throw new Error('No hay conexión con el servidor. Revisa que la API esté encendida.');
  }
  if (!response.ok) throw new Error('No se pudo generar el comprobante. Intenta de nuevo.');
  return response.blob();
}

export async function downloadReceipt(sale: Pick<ReceiptSale, 'code'> & { id: string }): Promise<void> {
  downloadBlob(await fetchReceiptPdf(sale.id), receiptFileName(sale.code));
}

export type SendResult = 'shared' | 'manual' | 'cancelled';

/**
 * WhatsApp with the PDF. Where the browser can share files (phones, or https) the PDF goes straight into the share sheet.
 * On the shop's local network (http) it cannot: the PDF is saved and the customer's chat opens with the message,
 * so the person only has to attach the file.
 */
export async function sendReceiptByWhatsapp(
  sale: Pick<ReceiptSale, 'code' | 'customerName' | 'total' | 'balance'> & { id: string },
  phone: string,
): Promise<SendResult> {
  const blob = await fetchReceiptPdf(sale.id);
  const name = receiptFileName(sale.code);
  const message = receiptMessage(sale);
  const file = new File([blob], name, { type: 'application/pdf' });

  if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], text: message });
      return 'shared';
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled';
      // Any other failure: fall back to the manual way below.
    }
  }
  downloadBlob(blob, name);
  window.open(whatsappUrl(message, phone), '_blank', 'noopener,noreferrer');
  return 'manual';
}
