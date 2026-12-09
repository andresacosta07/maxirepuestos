import { describe, expect, it } from 'vitest';
import { isPrepaidBill, prepaidBillDescription, supplierOwes } from './prepaid';

const line = (quantityOrdered: number, quantityReceived: number, unitCost: number | null, isClosed = false) => ({
  quantityOrdered,
  quantityReceived,
  unitCost,
  isClosed,
});

describe('pedidos de contado', () => {
  it('marca la factura del pedido', () => {
    expect(prepaidBillDescription('PED-000012')).toBe('PEDIDO PED-000012 (DE CONTADO)');
    expect(isPrepaidBill('PEDIDO PED-000012 (DE CONTADO)')).toBe(true);
    expect(isPrepaidBill('PEDIDO PED-000012 (VALOR ESTIMADO)')).toBe(false);
  });

  it('cancelado sin que llegue nada: el proveedor devuelve todo lo pagado', () => {
    expect(supplierOwes({ amount: 300_000, paid: 300_000, cancelled: true, lines: [line(2, 0, 50_000), line(1, 0, 100_000)] })).toBe(300_000);
  });

  it('lo que aún puede llegar no se cobra', () => {
    expect(supplierOwes({ amount: 300_000, paid: 300_000, cancelled: false, lines: [line(2, 0, 50_000), line(1, 0, 100_000)] })).toBe(0);
  });

  it('«No llegó» en una línea: debe la parte de esa línea según el costo', () => {
    // 2 × 50.000 (llegaron) y 1 × 100.000 (no llegó): la factura real de 330.000 se reparte 1/2 y 1/2.
    expect(supplierOwes({ amount: 330_000, paid: 330_000, cancelled: false, lines: [line(2, 2, 50_000), line(1, 0, 100_000, true)] })).toBe(165_000);
  });

  it('cancelado con parte recibida: debe solo lo que no llegó', () => {
    expect(supplierOwes({ amount: 400_000, paid: 400_000, cancelled: true, lines: [line(4, 1, 100_000)] })).toBe(300_000);
  });

  it('sin costos reparte por unidades', () => {
    expect(supplierOwes({ amount: 90_000, paid: 90_000, cancelled: true, lines: [line(2, 2, null), line(1, 0, null)] })).toBe(30_000);
  });

  it('si se pagó menos de lo que llegó, no debe nada', () => {
    expect(supplierOwes({ amount: 400_000, paid: 0, cancelled: true, lines: [line(4, 0, 100_000)] })).toBe(0);
    expect(supplierOwes({ amount: 400_000, paid: 100_000, cancelled: true, lines: [line(4, 2, 100_000)] })).toBe(0);
  });
});
