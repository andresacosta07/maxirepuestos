import { productName } from '@maxi/shared';
import type { OrderDetail } from '../../lib/types';

export const BUSINESS_NAME = 'MAXIREPUESTOS';

/** The lines the supplier must serve: what was ordered, in a readable one-line-per-product form. */
export function requestLines(order: OrderDetail): string[] {
  return order.lines.map((l, index) => `${index + 1}. ${l.brand} ${l.ref} — ${productName(l)} — Cantidad: ${l.quantityOrdered}`);
}

/** The message to send to the supplier (WhatsApp / email): short, friendly and with one line per product. */
export function requestMessage(order: OrderDetail, note: string): string {
  const parts = [
    `Hola, buen día. Somos ${BUSINESS_NAME}. Quisiéramos solicitarles los siguientes repuestos (pedido ${order.code}):`,
    '',
    ...requestLines(order),
    '',
    `Total: ${order.totals.units} unidades en ${order.lines.length} referencias.`,
  ];
  if (note.trim()) parts.push('', note.trim());
  parts.push('', 'Quedamos atentos a la disponibilidad y el valor. ¡Gracias!');
  return parts.join('\n');
}

/** Colombian numbers: a 10-digit number gets the country code 57 (wa.me needs it). Without a phone, WhatsApp asks for the contact. */
const whatsappPhone = (phone: string | null | undefined): string => {
  const digits = (phone ?? '').replace(/\D/g, '');
  return digits.length === 10 ? `57${digits}` : digits;
};

export const whatsappUrl = (message: string, phone?: string | null): string => `https://wa.me/${whatsappPhone(phone)}?text=${encodeURIComponent(message)}`;

export const mailtoUrl = (order: OrderDetail, message: string): string =>
  `mailto:${order.supplier.email ?? ''}?subject=${encodeURIComponent(`Solicitud de pedido ${order.code} — ${BUSINESS_NAME}`)}&body=${encodeURIComponent(message)}`;
