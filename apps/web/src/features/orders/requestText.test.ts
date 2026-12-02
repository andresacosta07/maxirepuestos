import { describe, expect, it } from 'vitest';
import type { OrderDetail } from '../../lib/types';
import { mailtoUrl, requestMessage, whatsappUrl } from './requestText';

const order = {
  code: 'PED-000007',
  supplier: { id: 's1', name: 'ABIN', email: 'ventas@abin.com', phone: '3001234567', contactName: 'Ana' },
  lines: [
    { brand: 'MONROE', ref: '72311', category: 'AMORTIGUADORES', application: 'VOLKSWAGEN JETTA', quantityOrdered: 4 },
    { brand: 'KMX', ref: 'CV19-5887', category: 'PUNTAS', application: 'TRANSPORTER', quantityOrdered: 1 },
  ],
  totals: { units: 5 },
} as unknown as OrderDetail;

describe('mensaje al proveedor', () => {
  // 2026-12-02: la marca y la referencia van primero (el proveedor busca por código) y luego qué es: categoría · aplicación.
  it('lista un producto por línea con su cantidad y el total', () => {
    const text = requestMessage(order, '');
    expect(text).toContain('pedido PED-000007');
    expect(text).toContain('1. MONROE 72311 — AMORTIGUADORES · VOLKSWAGEN JETTA — Cantidad: 4');
    expect(text).toContain('2. KMX CV19-5887 — PUNTAS · TRANSPORTER — Cantidad: 1');
    expect(text).toContain('Total: 5 unidades en 2 referencias.');
  });

  it('incluye la nota solo si se escribió', () => {
    expect(requestMessage(order, '   ')).not.toContain('entrega');
    expect(requestMessage(order, ' Necesitamos la entrega el viernes ')).toContain('Necesitamos la entrega el viernes');
  });
});

describe('enlaces de envío', () => {
  it('WhatsApp: un número de 10 dígitos recibe el prefijo de Colombia (57)', () => {
    expect(whatsappUrl('hola', '300 123 4567')).toMatch(/^https:\/\/wa\.me\/573001234567\?text=/);
    expect(whatsappUrl('hola', '+57 (300) 123-4567')).toMatch(/^https:\/\/wa\.me\/573001234567\?text=/);
  });

  it('WhatsApp: sin teléfono abre el selector de contactos', () => {
    expect(whatsappUrl('hola')).toMatch(/^https:\/\/wa\.me\/\?text=hola$/);
    expect(whatsappUrl('hola', null)).toMatch(/^https:\/\/wa\.me\/\?text=hola$/);
  });

  it('WhatsApp: el mensaje viaja codificado (saltos de línea, tildes y símbolos)', () => {
    const url = whatsappUrl('línea 1\nlínea 2 & más');
    expect(url).toContain(encodeURIComponent('línea 1\nlínea 2 & más'));
    expect(url).not.toContain('\n');
  });

  it('correo: va al correo del proveedor con el código del pedido en el asunto', () => {
    const url = mailtoUrl(order, 'cuerpo');
    expect(url.startsWith('mailto:ventas@abin.com?subject=')).toBe(true);
    expect(decodeURIComponent(url)).toContain('Solicitud de pedido PED-000007');
  });

  it('correo: un proveedor sin correo deja el destinatario vacío (no «null»)', () => {
    const url = mailtoUrl({ ...order, supplier: { ...order.supplier, email: null } }, 'x');
    expect(url.startsWith('mailto:?subject=')).toBe(true);
  });
});
