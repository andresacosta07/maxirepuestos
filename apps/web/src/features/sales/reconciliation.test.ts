import { describe, expect, it } from 'vitest';
import { reconciliationTerms } from './reconciliation';

const base = { sold: 0, salesCount: 0, credit: 0, earlier: 0, earlierPayments: 0, voided: 0, fees: 0, net: 0 };

describe('el cuadre «vendido → entró a las cuentas» en palabras', () => {
  it('solo muestra lo que aplica: hoy, la comisión de Mercado Libre', () => {
    expect(reconciliationTerms({ ...base, sold: 3_330_000, salesCount: 8, fees: 69_720, net: 3_260_280 })).toEqual([
      { sign: '', label: 'Vendido', amount: 3_330_000 },
      { sign: '−', label: 'comisión Mercado Libre', amount: 69_720 },
    ]);
  });

  it('un día con crédito, abonos y una venta anulada', () => {
    const terms = reconciliationTerms({ ...base, sold: 2_000_000, credit: 300_000, earlier: 150_000, voided: 50_000, net: 1_900_000 });
    expect(terms.map((t) => `${t.sign}${t.label}`)).toEqual([
      'Vendido',
      '−quedó a crédito',
      '+abonos de ventas de días anteriores',
      '+pagado en ventas anuladas (se devuelve en el cierre)',
    ]);
  });
});
