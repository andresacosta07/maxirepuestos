import { formatCop } from '../format';
import { TIME_ZONE } from '../constants';
import type { SaleLineType, SaleStatus } from './constants';

/** The shop's data printed on every receipt (the owner's own, taken from the paper receipts). */
export const BUSINESS = {
  name: 'MAXIREPUESTOS',
  tagline: 'VENTA DE REPUESTOS Y MANTENIMIENTO DE SUSPENSIÓN AUTOMOTRIZ',
  owner: 'JUAN DAVID ACOSTA',
  nit: '1110595278-3',
  address: 'CALLE 24 #5A-74 BARRIO EL CARMEN',
  city: 'IBAGUÉ - TOLIMA',
  phones: ['320 851 4100', '320 438 3881', '316 438 8107'],
  email: 'maxirepuestosdela24@gmail.com',
  facebook: 'MaxiRepuestos Ibague',
  instagram: 'maxirepuestosibague',
  brands: ['Mazda', 'Chevrolet', 'Kia', 'Hyundai'],
} as const;

export const RECEIPT_TITLE = 'COMPROBANTE DE VENTA';
export const RECEIPT_FOOTER = 'Después de un lapso de 15 días transcurridos, no se aceptan devoluciones ni reclamos.';

/** What a receipt needs of a sale. It has NO cost, profit or mechanic data: the customer never sees the 50/50. */
export interface ReceiptSale {
  code: string;
  createdAt: string;
  status: SaleStatus;
  customerName: string | null;
  customerPhone: string | null;
  vehiclePlate: string | null;
  vehicleModel: string | null;
  notes: string | null;
  total: number;
  paidTotal: number;
  balance: number;
  /** `name` y `detail` (ver SaleDetailLine): el nombre del repuesto en grande y marca/referencia debajo. Sin `name`, la descripción. */
  lines: ReadonlyArray<{
    type: SaleLineType;
    description: string;
    name?: string;
    detail?: string | null;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
  }>;
}

export interface ReceiptModel {
  title: string;
  /** "VEN-000001". */
  number: string;
  dateText: string;
  /** Only the fields that were given (a parts-only sale may have none). */
  customer: Array<{ label: string; value: string }>;
  rows: Array<{ quantity: string; description: string; detail: string | null; unitPrice: string; total: string }>;
  totalText: string;
  /** Extra lines under the total: what was paid and what is still owed (credit). */
  balanceRows: Array<{ label: string; value: string; warn: boolean }>;
  fullyPaid: boolean;
  notes: string | null;
  voided: boolean;
  footer: string;
}

const dateFormat = new Intl.DateTimeFormat('es-CO', { dateStyle: 'long', timeStyle: 'short', timeZone: TIME_ZONE });

/** Newer ICU versions use narrow no-break spaces that standard PDF fonts cannot draw. */
const NON_BREAKING_SPACES = new RegExp(String.raw`[\u202F\u00A0]`, 'g');
const plainSpaces = (text: string): string => text.replace(NON_BREAKING_SPACES, ' ');

export const formatReceiptDate = (iso: string): string => plainSpaces(dateFormat.format(new Date(iso)));

export function buildReceipt(sale: ReceiptSale): ReceiptModel {
  const customer = [
    { label: 'Señor(es)', value: sale.customerName },
    { label: 'Teléfono', value: sale.customerPhone },
    { label: 'Placa', value: sale.vehiclePlate },
    { label: 'Modelo', value: sale.vehicleModel },
  ].flatMap((field) => (field.value ? [{ label: field.label, value: field.value }] : []));

  const owes = sale.balance > 0 && sale.status !== 'VOID';
  return {
    title: RECEIPT_TITLE,
    number: sale.code,
    dateText: formatReceiptDate(sale.createdAt),
    customer,
    rows: sale.lines.map((line) => ({
      quantity: String(line.type === 'LABOR' ? 1 : line.quantity),
      description: line.name ?? line.description,
      detail: line.detail ?? null,
      unitPrice: line.type === 'LABOR' ? '' : plainSpaces(formatCop(line.unitPrice)),
      total: plainSpaces(formatCop(line.lineTotal)),
    })),
    totalText: plainSpaces(formatCop(sale.total)),
    balanceRows: owes
      ? [
          { label: 'Abonado', value: plainSpaces(formatCop(sale.paidTotal)), warn: false },
          { label: 'Saldo pendiente', value: plainSpaces(formatCop(sale.balance)), warn: true },
        ]
      : [],
    fullyPaid: sale.balance <= 0 && sale.status !== 'VOID',
    notes: sale.notes && sale.notes.trim() !== '' ? sale.notes.trim() : null,
    voided: sale.status === 'VOID',
    footer: RECEIPT_FOOTER,
  };
}

export const receiptFileName = (code: string): string => `comprobante-${code}.pdf`;

/** The WhatsApp message that goes with the PDF. */
export function receiptMessage(sale: Pick<ReceiptSale, 'code' | 'customerName' | 'total' | 'balance'>): string {
  const greeting = sale.customerName ? `Hola ${sale.customerName}, ` : 'Hola, ';
  const owes = sale.balance > 0 ? ` Queda un saldo pendiente de ${plainSpaces(formatCop(sale.balance))}.` : '';
  return `${greeting}te enviamos tu comprobante de venta ${sale.code} de ${BUSINESS.name} por ${plainSpaces(formatCop(sale.total))}.${owes} ¡Gracias por tu compra!`;
}
