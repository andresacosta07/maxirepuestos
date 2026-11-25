import { describe, expect, it } from 'vitest';
import {
  coverage,
  dueDateOf,
  dueState,
  daysUntil,
  nextMonth,
  payableCreateSchema,
  payablePaySchema,
  paymentOrder,
  recurringCreateSchema,
  generateRecurringSchema,
} from './index';

const bill = (id: string, balance: number, dueDate: string | null) => ({ id, balance, dueDate });

describe('orden y capacidad de pago', () => {
  it('se paga primero lo que vence antes; sin fecha, al final', () => {
    const order = paymentOrder([bill('c', 50_000, null), bill('b', 300_000, '2026-12-05'), bill('a', 900_000, '2026-12-01')]);
    expect(order.map((b) => b.id)).toEqual(['a', 'b', 'c']);
  });

  it('con la misma fecha, la de menor valor primero', () => {
    expect(paymentOrder([bill('big', 500_000, '2026-12-01'), bill('small', 100_000, '2026-12-01')]).map((b) => b.id)).toEqual(['small', 'big']);
  });

  it('alcanza para las primeras; la que no cabe muestra cuánto falta y las siguientes no se adelantan', () => {
    const bills = [
      bill('arriendo', 1_500_000, '2026-12-01'),
      bill('luz', 200_000, '2026-12-03'),
      bill('factura', 4_000_000, '2026-12-10'),
      bill('agua', 30_000, '2026-12-12'),
    ];
    const result = coverage(bills, 2_000_000);
    expect(result.get('arriendo')).toEqual({ covered: true, shortfall: 0 });
    expect(result.get('luz')).toEqual({ covered: true, shortfall: 0 });
    expect(result.get('factura')).toEqual({ covered: false, shortfall: 3_700_000 });
    expect(result.get('agua')).toEqual({ covered: false, shortfall: 30_000 }); // la pequeña no le quita la plata a la urgente
  });

  it('sin plata disponible nada alcanza, y con mucha todo alcanza', () => {
    const bills = [bill('a', 100, '2026-12-01'), bill('b', 200, null)];
    expect([...coverage(bills, 0).values()].every((c) => !c.covered)).toBe(true);
    expect([...coverage(bills, 1_000_000).values()].every((c) => c.covered)).toBe(true);
  });
});

describe('fechas límite', () => {
  it('días que faltan y estado', () => {
    expect(daysUntil('2026-12-05', '2026-12-01')).toBe(4);
    expect(daysUntil('2026-11-30', '2026-12-01')).toBe(-1);
    expect(daysUntil(null, '2026-12-01')).toBeNull();
    expect(dueState('2026-11-30', '2026-12-01')).toBe('OVERDUE');
    expect(dueState('2026-12-01', '2026-12-01')).toBe('SOON');
    expect(dueState('2026-12-08', '2026-12-01')).toBe('SOON');
    expect(dueState('2026-12-09', '2026-12-01')).toBe('LATER');
    expect(dueState(null, '2026-12-01')).toBe('NONE');
  });

  it('fecha de una factura fija y mes siguiente', () => {
    expect(dueDateOf('2026-12', 5)).toBe('2026-12-05');
    expect(nextMonth('2026-11')).toBe('2026-12');
    expect(nextMonth('2026-12')).toBe('2027-01');
  });
});

describe('validaciones', () => {
  it('una factura de proveedor exige proveedor; arriendo y servicios no lo llevan', () => {
    const base = { description: 'factura abin 123', amount: 800_000 };
    expect(payableCreateSchema.safeParse({ ...base, kind: 'SUPPLIER_INVOICE', supplierId: 's1' }).success).toBe(true);
    expect(payableCreateSchema.safeParse({ ...base, kind: 'SUPPLIER_INVOICE' }).success).toBe(false);
    expect(payableCreateSchema.safeParse({ ...base, kind: 'RENT' }).success).toBe(true);
    expect(payableCreateSchema.safeParse({ ...base, kind: 'RENT', supplierId: 's1' }).success).toBe(false);
    expect(payableCreateSchema.safeParse({ ...base, kind: 'SUPPLIER_INVOICE', purchaseOrderId: 'o1' }).success).toBe(false);
  });

  it('normaliza la descripción y rechaza valores inválidos', () => {
    expect(payableCreateSchema.parse({ kind: 'UTILITY', description: 'energía noviembre', amount: 150_000, dueDate: '2026-12-05' }).description).toBe(
      'ENERGÍA NOVIEMBRE',
    );
    for (const bad of [{ amount: 0 }, { amount: 10.5 }, { description: 'ab' }, { dueDate: '05/12/2026' }, { kind: 'OTRO' }]) {
      expect(payableCreateSchema.safeParse({ kind: 'UTILITY', description: 'energía', amount: 1000, ...bad }).success, JSON.stringify(bad)).toBe(false);
    }
  });

  it('el pago exige cuenta (siempre se elige) y valor entero mayor a 0', () => {
    expect(payablePaySchema.safeParse({ accountId: 'a', amount: 1000 }).success).toBe(true);
    expect(payablePaySchema.safeParse({ amount: 1000 }).success).toBe(false);
    expect(payablePaySchema.safeParse({ accountId: 'a', amount: 0 }).success).toBe(false);
    expect(payablePaySchema.safeParse({ accountId: 'a', amount: 1000, day: 'ayer' }).success).toBe(false);
  });

  it('las facturas fijas: día entre 1 y 28 y mes válido', () => {
    expect(recurringCreateSchema.safeParse({ name: 'arriendo local', kind: 'RENT', amount: 1_500_000, dueDay: 5 }).success).toBe(true);
    expect(recurringCreateSchema.safeParse({ name: 'arriendo local', kind: 'RENT', amount: 1_500_000, dueDay: 31 }).success).toBe(false);
    expect(recurringCreateSchema.safeParse({ name: 'factura', kind: 'SUPPLIER_INVOICE', amount: 1, dueDay: 1 }).success).toBe(false);
    expect(generateRecurringSchema.safeParse({ month: '2026-12' }).success).toBe(true);
    expect(generateRecurringSchema.safeParse({ month: '2026-13' }).success).toBe(false);
  });
});
