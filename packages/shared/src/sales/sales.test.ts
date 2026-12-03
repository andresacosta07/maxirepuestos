import { describe, expect, it } from 'vitest';
import {
  costBreakdownOf,
  formatSaleCode,
  profitOf,
  saleCreateSchema,
  saleListQuerySchema,
  salePaymentCreateSchema,
  saleStatusFor,
  saleTotals,
  saleVoidSchema,
  splitLabor,
} from './index';

const part = { type: 'PRODUCT', productId: 'p1', quantity: 2, unitPrice: 50_000 } as const;
const labor = { type: 'LABOR', description: 'cambio de amortiguadores', unitPrice: 500_000 } as const;
const customer = { customerName: 'juan pérez', customerPhone: '300 123 4567', vehiclePlate: 'abc-123', vehicleModel: 'spark gt 2015' };

describe('mano de obra 50/50', () => {
  it('500.000 se reparten 250.000 para el mecánico y 250.000 para el taller', () => {
    expect(splitLabor(500_000)).toEqual({ mechanic: 250_000, shop: 250_000 });
  });

  it('un peso impar se queda en el taller', () => {
    expect(splitLabor(100_001)).toEqual({ mechanic: 50_000, shop: 50_001 });
  });
});

describe('totales de la venta', () => {
  it('los repuestos son 100 % del taller y la mano de obra se divide', () => {
    const totals = saleTotals([part, { type: 'USED_PART', quantity: 1, unitPrice: 80_000 }, labor]);
    expect(totals).toEqual({ total: 680_000, partsTotal: 180_000, laborTotal: 500_000, mechanicTotal: 250_000, shopLaborTotal: 250_000 });
  });

  it('solo repuestos: el mecánico no recibe nada', () => {
    expect(saleTotals([part]).mechanicTotal).toBe(0);
  });

  it('solo mano de obra', () => {
    expect(saleTotals([labor])).toMatchObject({ total: 500_000, partsTotal: 0, mechanicTotal: 250_000 });
  });
});

describe('estado y utilidad', () => {
  it('pagada solo cuando se cubre el total', () => {
    expect(saleStatusFor(100_000, 100_000)).toBe('PAID');
    expect(saleStatusFor(100_000, 40_000)).toBe('OPEN');
    expect(saleStatusFor(100_000, 0)).toBe('OPEN');
  });

  it('utilidad sobre el costo; negativa si se vende por debajo', () => {
    expect(profitOf(150_000, 100_000)).toEqual({ amount: 50_000, pct: 0.5 });
    expect(profitOf(90_000, 100_000).amount).toBe(-10_000);
    expect(profitOf(10_000, 0).pct).toBeNull();
  });

  it('desglose del costo: bruto, descuento, neto, IVA y costo con IVA', () => {
    const breakdown = costBreakdownOf({ costGross: 100_000, costNet: 90_000, costWithIva: 107_100 });
    expect(breakdown).toEqual({ gross: 100_000, discountAmount: 10_000, discountPct: 0.1, net: 90_000, ivaAmount: 17_100, ivaPct: 0.19, withIva: 107_100 });
    expect(costBreakdownOf({ costGross: null, costNet: null, costWithIva: null })).toBeNull();
    expect(costBreakdownOf({ costGross: 0, costNet: 0, costWithIva: 0 })).toBeNull();
  });

  it('consecutivo VEN-000001', () => {
    expect(formatSaleCode(1)).toBe('VEN-000001');
    expect(formatSaleCode(123456)).toBe('VEN-123456');
  });
});

describe('crear una venta', () => {
  const pay = { accountId: 'a1', amount: 100_000 };

  it('solo repuestos, pagada completa y sin datos del cliente', () => {
    expect(saleCreateSchema.safeParse({ lines: [part], payments: [{ accountId: 'a1', amount: 100_000 }] }).success).toBe(true);
  });

  it('con mano de obra exige nombre, teléfono, placa y modelo', () => {
    const result = saleCreateSchema.safeParse({ lines: [labor], payments: [{ accountId: 'a1', amount: 500_000 }] });
    expect(result.success).toBe(false);
    const fields = result.error?.issues.map((i) => i.path[0]);
    expect(fields).toEqual(expect.arrayContaining(['customerName', 'customerPhone', 'vehiclePlate', 'vehicleModel']));
  });

  it('«el cliente no dejó datos»: con mano de obra no se exige nada, pero con saldo por pagar sí no se puede omitir', () => {
    expect(saleCreateSchema.safeParse({ lines: [labor], payments: [{ accountId: 'a1', amount: 500_000 }], noCustomerData: true }).success).toBe(true);
    const credit = saleCreateSchema.safeParse({ lines: [part], payments: [], noCustomerData: true });
    expect(credit.success).toBe(false);
    expect(credit.error?.issues.map((i) => i.path[0])).toEqual(['noCustomerData']);
  });

  it('con los datos completos pasa y los normaliza (mayúsculas, placa sin guion, teléfono solo números)', () => {
    const result = saleCreateSchema.parse({ lines: [labor, part], payments: [{ accountId: 'a1', amount: 600_000 }], ...customer });
    expect(result).toMatchObject({ customerName: 'JUAN PÉREZ', customerPhone: '3001234567', vehiclePlate: 'ABC123', vehicleModel: 'SPARK GT 2015' });
  });

  it('a crédito (queda saldo) exige nombre y teléfono aunque sean solo repuestos', () => {
    const result = saleCreateSchema.safeParse({ lines: [part], payments: [pay] });
    expect(result.success).toBe(true); // 100.000 de 100.000: sin saldo
    const credit = saleCreateSchema.safeParse({ lines: [part], payments: [{ accountId: 'a1', amount: 40_000 }] });
    expect(credit.success).toBe(false);
    expect(credit.error?.issues.map((i) => i.path[0])).toEqual(expect.arrayContaining(['customerName', 'customerPhone']));
    expect(saleCreateSchema.safeParse({ lines: [part], payments: [], customerName: 'ana', customerPhone: '3001234567' }).success).toBe(true);
  });

  it('los pagos no pueden superar el total', () => {
    const result = saleCreateSchema.safeParse({ lines: [part], payments: [{ accountId: 'a1', amount: 100_001 }] });
    expect(result.success).toBe(false);
  });

  it('rechaza ventas vacías, repuestos repetidos, cantidades y precios inválidos, placas y teléfonos malos y campos desconocidos', () => {
    const base = { payments: [] as unknown[], customerName: 'ana', customerPhone: '3001234567' };
    expect(saleCreateSchema.safeParse({ ...base, lines: [] }).success).toBe(false);
    expect(saleCreateSchema.safeParse({ ...base, lines: [part, part] }).success).toBe(false);
    expect(saleCreateSchema.safeParse({ ...base, lines: [{ ...part, quantity: 0 }] }).success).toBe(false);
    expect(saleCreateSchema.safeParse({ ...base, lines: [{ ...part, unitPrice: -1 }] }).success).toBe(false);
    expect(saleCreateSchema.safeParse({ ...base, lines: [{ ...part, unitPrice: 10.5 }] }).success).toBe(false);
    expect(saleCreateSchema.safeParse({ ...base, lines: [{ ...labor, unitPrice: 0 }] }).success).toBe(false);
    expect(saleCreateSchema.safeParse({ ...base, lines: [part], extra: 1 }).success).toBe(false);
    expect(saleCreateSchema.safeParse({ ...base, ...customer, vehiclePlate: '12', lines: [labor] }).success).toBe(false);
    expect(saleCreateSchema.safeParse({ ...base, ...customer, customerPhone: '123', lines: [labor] }).success).toBe(false);
  });
});

describe('historial, abonos y anulación', () => {
  it('la búsqueda acepta texto, fechas y estado, y rechaza campos o estados desconocidos', () => {
    expect(saleListQuerySchema.parse({ q: ' abc123 ', from: '2026-11-01', to: '2026-11-30', status: 'OPEN', page: '2' })).toMatchObject({
      q: 'abc123',
      status: 'OPEN',
      page: 2,
      pageSize: 25,
    });
    expect(saleListQuerySchema.safeParse({ status: 'DELETED' }).success).toBe(false);
    expect(saleListQuerySchema.safeParse({ from: '01/11/2026' }).success).toBe(false);
    expect(saleListQuerySchema.safeParse({ pageSize: '500' }).success).toBe(false);
    expect(saleListQuerySchema.safeParse({ cost: '1' }).success).toBe(false);
  });

  it('un abono necesita cuenta y un valor entero mayor a 0', () => {
    expect(salePaymentCreateSchema.safeParse({ accountId: 'a1', amount: 50_000 }).success).toBe(true);
    expect(salePaymentCreateSchema.safeParse({ accountId: 'a1', amount: 0 }).success).toBe(false);
    expect(salePaymentCreateSchema.safeParse({ accountId: 'a1', amount: 10.5 }).success).toBe(false);
    expect(salePaymentCreateSchema.safeParse({ amount: 1000 }).success).toBe(false);
  });

  it('anular exige un motivo', () => {
    expect(saleVoidSchema.safeParse({ reason: 'se equivocó de repuesto' }).success).toBe(true);
    expect(saleVoidSchema.safeParse({ reason: ' ' }).success).toBe(false);
    expect(saleVoidSchema.safeParse({}).success).toBe(false);
  });
});

describe('ventas por Mercado Libre', () => {
  const line = { type: 'PRODUCT', productId: 'p1', quantity: 1, unitPrice: 200_000 } as const;
  const ml = { lines: [line], channel: 'MERCADO_LIBRE', commission: 28_000, payments: [{ accountId: 'ml', amount: 200_000 }] };

  it('se paga completa con una sola cuenta y lleva la comisión que se queda el marketplace', () => {
    expect(saleCreateSchema.parse(ml)).toMatchObject({ channel: 'MERCADO_LIBRE', commission: 28_000 });
    expect(saleCreateSchema.safeParse({ ...ml, payments: [] }).success).toBe(false);
    expect(saleCreateSchema.safeParse({ ...ml, payments: [{ accountId: 'ml', amount: 100_000 }] }).success).toBe(false);
    expect(
      saleCreateSchema.safeParse({
        ...ml,
        payments: [
          { accountId: 'a', amount: 100_000 },
          { accountId: 'b', amount: 100_000 },
        ],
      }).success,
    ).toBe(false);
  });

  it('la comisión debe ser menor al valor de la venta; en la tienda no hay comisión', () => {
    expect(saleCreateSchema.safeParse({ ...ml, commission: 200_000 }).success).toBe(false);
    expect(saleCreateSchema.safeParse({ ...ml, commission: 0 }).success).toBe(true);
    const shop = { lines: [line], payments: [{ accountId: 'cash', amount: 200_000 }] };
    expect(saleCreateSchema.parse(shop)).toMatchObject({ channel: 'SHOP', commission: 0 });
    expect(saleCreateSchema.safeParse({ ...shop, commission: 5_000 }).success).toBe(false);
  });
});
