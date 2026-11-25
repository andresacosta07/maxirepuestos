import { describe, expect, it } from 'vitest';
import { buildFiscalBook, fiscalMonthSchema } from './book';

describe('libro fiscal', () => {
  it('una fila por día del mes, con ingreso, compras, saldo del día y totales (como el Excel del dueño)', () => {
    const book = buildFiscalBook(
      '2026-11',
      [
        { day: '2026-11-04', amount: 130_000 },
        { day: '2026-11-17', amount: 400_000 },
        { day: '2026-11-17', amount: 260_000 },
      ],
      [
        { day: '2026-11-13', amount: 894_520, detail: 'ABIN' },
        { day: '2026-11-17', amount: 1_000_000, detail: 'CASTELMOTORS' },
        { day: '2026-11-17', amount: 649_128, detail: 'ABIN' },
      ],
    );
    expect(book.rows).toHaveLength(30);
    expect(book.rows[3]).toMatchObject({ dayOfMonth: 4, incomeDetail: 'Venta productos', income: 130_000, purchases: 0, purchaseDetail: '', balance: 130_000 });
    expect(book.rows[12]).toMatchObject({ income: 0, incomeDetail: '', purchases: 894_520, purchaseDetail: 'Compra mercancía · ABIN', balance: -894_520 });
    expect(book.rows[16]).toMatchObject({ income: 660_000, purchases: 1_649_128, purchaseDetail: 'Compra mercancía · ABIN, CASTELMOTORS', balance: -989_128 });
    expect(book.rows[0]).toMatchObject({ income: 0, purchases: 0, balance: 0, incomeDetail: '', purchaseDetail: '' });
    expect(book.totals).toEqual({ income: 790_000, purchases: 2_543_648, balance: -1_753_648 });
  });

  it('respeta los meses de 28, 29 y 31 días, y valida el mes', () => {
    expect(buildFiscalBook('2026-02', [], []).rows).toHaveLength(28);
    expect(buildFiscalBook('2028-02', [], []).rows).toHaveLength(29);
    expect(buildFiscalBook('2026-12', [], []).rows).toHaveLength(31);
    expect(fiscalMonthSchema.safeParse('2026-13').success).toBe(false);
  });
});
