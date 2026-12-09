import { describe, expect, it } from 'vitest';
import { defaultPayAccount, estimatedInvoice } from './draftMath';

describe('borrador del pedido', () => {
  it('estima la factura con el costo con IVA; sin costo o con cantidad inválida no suma', () => {
    expect(
      estimatedInvoice([
        { quantity: 2, unitCost: 119_000 },
        { quantity: 1, unitCost: null },
        { quantity: Number.NaN, unitCost: 50_000 },
        { quantity: 3, unitCost: 10_000 },
      ]),
    ).toBe(268_000);
  });

  it('paga por defecto desde el efectivo', () => {
    expect(
      defaultPayAccount([
        { id: 'n', kind: 'DIGITAL' },
        { id: 'e', kind: 'CASH' },
      ]),
    ).toBe('e');
    expect(defaultPayAccount([{ id: 'n', kind: 'DIGITAL' }])).toBe('n');
    expect(defaultPayAccount([])).toBe('');
  });
});
