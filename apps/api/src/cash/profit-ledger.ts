import { buildProfitDetail, formatSaleCode, productDetail, productName, type PeriodExpenses, type ProfitDetail, type ProfitSale } from '@maxi/shared';
import { endOfDay, startOfDay } from '../common/day-range';
import type { Db } from './cash-ledger';

/**
 * La ganancia y los gastos de un período (días de Bogotá, `first`..`last`), en UN solo lugar: la usan el cierre del día (con su
 * detalle línea por línea) y el cierre de mes (sus totales). Así la suma de los días da exactamente la utilidad del mes.
 */
export async function profitBetween(db: Db, first: string, last: string): Promise<{ detail: ProfitDetail; expenses: PeriodExpenses }> {
  // Una consulta tras otra (no en paralelo): el cierre de mes la llama dentro de su transacción.
  const sales = await salesBetween(db, first, last);
  const expenses = await expensesBetween(db, first, last);
  return { detail: buildProfitDetail(sales), expenses };
}

/** Las ventas no anuladas hechas en el período, con el costo guardado en cada línea y el nombre con que se muestra. */
async function salesBetween(db: Db, first: string, last: string): Promise<ProfitSale[]> {
  const rows = await db.sale.findMany({
    where: { status: { not: 'VOID' }, createdAt: { gte: startOfDay(first), lte: endOfDay(last) } },
    orderBy: { number: 'asc' },
    select: {
      id: true,
      number: true,
      total: true,
      paidTotal: true,
      laborTotal: true,
      mechanicTotal: true,
      commission: true,
      mechanic: { select: { name: true } },
      lines: {
        orderBy: { id: 'asc' },
        select: {
          type: true,
          description: true,
          quantity: true,
          unitPrice: true,
          lineTotal: true,
          unitCost: true,
          listPrice: true,
          mechanicShare: true,
          purchaseAccountId: true,
          product: {
            select: {
              manufacturerRef: true,
              applicationText: true,
              brand: { select: { name: true } },
              category: { select: { name: true } },
              position: { select: { name: true } },
              side: { select: { name: true } },
            },
          },
        },
      },
    },
  });
  const accounts = await db.paymentAccount.findMany({ select: { id: true, name: true } });
  const accountName = new Map(accounts.map((a) => [a.id, a.name]));

  return rows.map(({ number, mechanic, lines, ...sale }) => ({
    ...sale,
    code: formatSaleCode(number),
    lines: lines.map(({ product, description, purchaseAccountId, ...line }) => {
      // Igual que en Ventas: el repuesto del inventario por su categoría y aplicación (con marca y referencia debajo).
      if (product) {
        return {
          ...line,
          name: productName({ category: product.category.name, application: product.applicationText }),
          detail: productDetail({ brand: product.brand.name, ref: product.manufacturerRef, position: product.position?.name, side: product.side?.name }),
        };
      }
      const from = purchaseAccountId ? accountName.get(purchaseAccountId) : undefined;
      const detail = line.type === 'OUTSIDE_PART' && from ? `Comprado con ${from}` : line.type === 'LABOR' && mechanic ? `Mecánico: ${mechanic.name}` : null;
      return { ...line, name: description, detail };
    }),
  }));
}

/**
 * Los gastos registrados en el período que restan de la utilidad: gastos varios, almuerzos, comisiones y cargos, arriendo y
 * servicios pagados, fletes de la mercancía recibida y el descuadre. Una factura de proveedor NO es gasto (se paga con el costo de lo vendido); el pago al
 * mecánico tampoco (su mitad ya no está en la ganancia) ni la compra de un repuesto por fuera (ya está descontada en su ganancia).
 */
async function expensesBetween(db: Db, first: string, last: string): Promise<PeriodExpenses> {
  const entries = await db.cashEntry.findMany({
    where: { voidedAt: null, day: { gte: first, lte: last }, type: { in: ['EXPENSE', 'LUNCH', 'FEE', 'BILL_PAYMENT', 'DISCREPANCY'] } },
    select: { type: true, amount: true, payableId: true },
  });
  const payableIds = [...new Set(entries.flatMap((e) => (e.type === 'BILL_PAYMENT' && e.payableId ? [e.payableId] : [])))];
  const kinds = new Map((await db.payable.findMany({ where: { id: { in: payableIds } }, select: { id: true, kind: true } })).map((p) => [p.id, p.kind]));

  const total = (predicate: (e: (typeof entries)[number]) => boolean) => entries.filter(predicate).reduce((sum, e) => sum + Math.abs(e.amount), 0);
  // Fletes de la mercancía recibida (2026-12-11): gasto del día en que llegó; la plata sale al pagar la factura (que no es gasto).
  const freight = await db.purchaseFreight.aggregate({ where: { day: { gte: first, lte: last } }, _sum: { amount: true } });
  return {
    expensesFreight: freight._sum.amount ?? 0,
    expensesMisc: total((e) => e.type === 'EXPENSE'),
    expensesLunch: total((e) => e.type === 'LUNCH'),
    expensesFees: total((e) => e.type === 'FEE'),
    expensesBills: total((e) => e.type === 'BILL_PAYMENT' && kinds.get(e.payableId ?? '') !== 'SUPPLIER_INVOICE'),
    discrepancy: entries.filter((e) => e.type === 'DISCREPANCY').reduce((sum, e) => sum + e.amount, 0),
  };
}
