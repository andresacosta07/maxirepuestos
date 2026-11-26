import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { closedMonthOf } from '../src/cash/cash.service';
import { safeCell } from '../src/inventory/export.service';
import { createProduct } from './helpers/factories';
import { startTestApp, type TestApp } from './helpers/test-app';

/** Prisma informa el rechazo de un trigger como P2003 (ver CLAUDE.md); ninguno de estos cambios toca una relación real. */
const TRIGGER_ABORT = { code: 'P2003' };

describe('reglas que no tenían prueba (B-18 de AUDITORIA.md)', () => {
  describe('Excel exportado: una celda nunca se interpreta como fórmula', () => {
    it('neutraliza lo que empieza con = + - @ tabulación o salto de línea, y deja igual el resto', () => {
      for (const dangerous of ['=HYPERLINK("http://x","clic")', '+57 300 1234567', '-1+1', '@SUM(A1)', '\t=1', '\r=1']) {
        assert.equal(safeCell(dangerous), `'${dangerous}`, JSON.stringify(dangerous));
      }
      for (const normal of ['MONROE', 'AMO-000123', '3001234567', 'JETTA (05/17)', '']) assert.equal(safeCell(normal), normal);
      assert.equal(safeCell(null), null);
    });
  });

  describe('en la base de datos', () => {
    let app: TestApp;
    before(async () => {
      app = await startTestApp();
    });
    after(async () => {
      await app.close();
    });

    const closedMonth = (month: string, overrides: Record<string, number> = {}) =>
      app.prisma.monthClose.create({
        data: {
          month,
          status: 'CLOSED',
          day: `${month}-28`,
          productsProfit: 0,
          usedParts: 0,
          laborShop: 0,
          commissions: 0,
          expenses: 0,
          discrepancy: 0,
          utility: 0,
          investmentKept: 0,
          sellerPay: 0,
          mechanicBonus: 0,
          ownerPay: 0,
          ...overrides,
        },
      });

    it('un día de un mes ya cerrado no se reabre: primero hay que reabrir el mes', async () => {
      await closedMonth('2025-01');
      assert.match((await closedMonthOf(app.prisma, '2025-01-15')) ?? '', /mes ya cerrado \(2025-01\)/);
      assert.equal(await closedMonthOf(app.prisma, '2025-02-15'), null, 'otro mes sí se puede');

      const res = await app.request<{ message: string }>('POST', '/cash/days/2025-01-15/reopen', { reason: 'prueba' });
      assert.equal(res.status, 422);
      assert.match(res.body.message, /reabre primero el cierre de ese mes/);
    });

    it('un cierre de mes no se borra (se reabre) y no se guarda con pagos negativos', async () => {
      await assert.rejects(() => app.prisma.monthClose.delete({ where: { month: '2025-01' } }), TRIGGER_ABORT);
      for (const field of ['sellerPay', 'mechanicBonus', 'ownerPay', 'investmentKept']) {
        await assert.rejects(() => closedMonth('2025-03', { [field]: -1 }), TRIGGER_ABORT, field);
      }
    });

    it('una factura fija necesita valor mayor que 0 y día de vencimiento entre 1 y 28, al crearla y al cambiarla', async () => {
      const bill = (data: { amount: number; dueDay: number }, name: string) =>
        app.prisma.recurringBill.create({ data: { name, nameKey: name.toLowerCase(), kind: 'RENT', ...data } });
      await assert.rejects(() => bill({ amount: 0, dueDay: 5 }, 'Cero'), TRIGGER_ABORT);
      await assert.rejects(() => bill({ amount: 100000, dueDay: 29 }, 'Dia 29'), TRIGGER_ABORT);
      const ok = await bill({ amount: 100000, dueDay: 28 }, 'Arriendo');
      await assert.rejects(() => app.prisma.recurringBill.update({ where: { id: ok.id }, data: { dueDay: 0 } }), TRIGGER_ABORT);
      await assert.rejects(() => app.prisma.recurringBill.update({ where: { id: ok.id }, data: { amount: -5 } }), TRIGGER_ABORT);
    });

    it('el historial de precios no se borra', async () => {
      const product = await createProduct(app);
      const entry = await app.prisma.priceHistory.findFirstOrThrow({ where: { productId: product.id } });
      await assert.rejects(() => app.prisma.priceHistory.delete({ where: { id: entry.id } }), TRIGGER_ABORT);
    });
  });
});
