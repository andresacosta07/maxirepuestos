import { describe, expect, it } from 'vitest';
import { BUSINESS, buildReceipt, receiptFileName, receiptMessage, type ReceiptSale } from './receipt';

const sale: ReceiptSale = {
  code: 'VEN-000007',
  createdAt: '2026-11-24T22:53:00.000Z', // 5:53 p. m. in Bogotá (UTC-5)
  status: 'PAID',
  customerName: 'JUAN PÉREZ',
  customerPhone: '3001234567',
  vehiclePlate: 'ABC123',
  vehicleModel: 'SPARK GT 2015',
  notes: null,
  total: 673_000,
  paidTotal: 673_000,
  balance: 0,
  lines: [
    { type: 'PRODUCT', description: 'MONROE G7312', quantity: 1, unitPrice: 173_000, lineTotal: 173_000 },
    { type: 'LABOR', description: 'CAMBIO DE AMORTIGUADORES', quantity: 1, unitPrice: 500_000, lineTotal: 500_000 },
  ],
};

describe('modelo del comprobante', () => {
  it('trae el consecutivo, la fecha de Bogotá, el cliente y las líneas con su valor', () => {
    const model = buildReceipt(sale);
    expect(model.number).toBe('VEN-000007');
    expect(model.dateText).toMatch(/24 de noviembre de 2026/);
    expect(model.dateText).toMatch(/5:53/);
    expect(model.customer).toEqual([
      { label: 'Señor(es)', value: 'JUAN PÉREZ' },
      { label: 'Teléfono', value: '3001234567' },
      { label: 'Placa', value: 'ABC123' },
      { label: 'Modelo', value: 'SPARK GT 2015' },
    ]);
    expect(model.rows.map((r) => [r.quantity, r.description])).toEqual([
      ['1', 'MONROE G7312'],
      ['1', 'CAMBIO DE AMORTIGUADORES'],
    ]);
    expect(model.totalText).toMatch(/673\.000/);
    expect(model.fullyPaid).toBe(true);
    expect(model.balanceRows).toEqual([]);
  });

  it('la mano de obra no muestra valor unitario y el texto no lleva espacios que el PDF no pueda dibujar', () => {
    const model = buildReceipt(sale);
    expect(model.rows[1]?.unitPrice).toBe('');
    expect(JSON.stringify(model)).not.toMatch(/[\u202F\u00A0]/);
  });

  it('el cliente NUNCA ve el reparto con el mecánico ni costos', () => {
    expect(JSON.stringify(buildReceipt(sale))).not.toMatch(/mecánico|mechanic|50 ?%|cost|utilidad|profit/i);
  });

  it('a crédito muestra lo abonado y el saldo pendiente', () => {
    const model = buildReceipt({ ...sale, paidTotal: 200_000, balance: 473_000 });
    expect(model.fullyPaid).toBe(false);
    expect(model.balanceRows.map((r) => [r.label, r.warn])).toEqual([
      ['Abonado', false],
      ['Saldo pendiente', true],
    ]);
    expect(model.balanceRows[1]?.value).toMatch(/473\.000/);
  });

  it('una venta de solo repuestos sin cliente no inventa datos, y una anulada se marca', () => {
    const model = buildReceipt({
      ...sale,
      customerName: null,
      customerPhone: null,
      vehiclePlate: null,
      vehicleModel: null,
      status: 'VOID',
      paidTotal: 100_000,
      balance: 573_000,
    });
    expect(model.customer).toEqual([]);
    expect(model.voided).toBe(true);
    expect(model.balanceRows).toEqual([]);
    expect(model.fullyPaid).toBe(false);
  });

  it('las observaciones solo salen si hay texto', () => {
    expect(buildReceipt({ ...sale, notes: '  ' }).notes).toBeNull();
    expect(buildReceipt({ ...sale, notes: ' garantía 30 días ' }).notes).toBe('garantía 30 días');
  });

  it('nombre del archivo y mensaje de WhatsApp con el consecutivo', () => {
    expect(receiptFileName('VEN-000007')).toBe('comprobante-VEN-000007.pdf');
    const message = receiptMessage({ code: 'VEN-000007', customerName: 'JUAN PÉREZ', total: 673_000, balance: 0 });
    expect(message).toContain('VEN-000007');
    expect(message).toContain(BUSINESS.name);
    expect(message).toMatch(/^Hola JUAN PÉREZ, /);
    expect(receiptMessage({ code: 'VEN-000008', customerName: null, total: 50_000, balance: 20_000 })).toMatch(/^Hola, .*saldo pendiente de .*20\.000/);
  });
});
