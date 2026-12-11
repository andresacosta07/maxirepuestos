import { savedSaleProfit, totalProfit, type SaleProfit, type SavedSaleLine } from '../sales/profit';
import { monthUtility, type MonthFigures } from './month';

/**
 * GANANCIA LÍNEA POR LÍNEA (2026-12-04, pedido del usuario para revisar el cierre del día): lo que ganó cada repuesto del
 * inventario, cada repuesto de segunda, cada repuesto comprado por fuera y cada mano de obra, y lo que se quedó Mercado Libre.
 * Los totales salen de la MISMA fórmula de la utilidad de una venta y del cierre de mes (`savedSaleProfit`), así que la suma de
 * los días da exactamente la utilidad del mes.
 */

/** Los tipos de línea que dan ganancia, en el orden en que se muestran. */
export const PROFIT_LINE_TYPES = ['PRODUCT', 'USED_PART', 'OUTSIDE_PART', 'LABOR'] as const;
export type ProfitLineType = (typeof PROFIT_LINE_TYPES)[number];

/** Una línea guardada de una venta, con su nombre para mostrar. */
export interface ProfitSaleLine extends SavedSaleLine {
  name: string;
  /** Debajo del nombre: marca y referencia (inventario), cuenta de la compra (por fuera) o el mecánico (mano de obra). */
  detail: string | null;
  /** Inventario: el precio del sistema cuando se vendió (por unidad). */
  listPrice: number | null;
  /** Mano de obra: la mitad del mecánico de esta línea. */
  mechanicShare: number;
}

/** Una venta no anulada del período, con lo necesario para su ganancia. */
export interface ProfitSale {
  id: string;
  code: string;
  total: number;
  paidTotal: number;
  laborTotal: number;
  mechanicTotal: number;
  commission: number;
  lines: readonly ProfitSaleLine[];
}

/** Una línea de la ganancia, como la ve el administrador. */
export interface ProfitLine {
  saleId: string;
  saleCode: string;
  /** La venta quedó con saldo por pagar: su ganancia cuenta igual, el día de la venta. */
  onCredit: boolean;
  name: string;
  detail: string | null;
  quantity: number;
  /** Lo que se cobró por la línea. */
  sold: number;
  /** Inventario: el precio del sistema por unidad cuando se vendió (para ver si se cambió el precio). */
  listPrice: number | null;
  /**
   * Lo que se descuenta de lo cobrado: el costo con IVA guardado (inventario), lo que costó la compra (por fuera) o la mitad del
   * mecánico (mano de obra); 0 en un repuesto de segunda. null = repuesto del inventario SIN costo guardado (todo cuenta como ganancia).
   */
  cost: number | null;
  profit: number;
}

export interface ProfitCommission {
  saleId: string;
  saleCode: string;
  /** El total de la venta. */
  total: number;
  /** Lo que se quedó Mercado Libre. */
  amount: number;
}

export interface ProfitDetail {
  /** Las líneas de cada tipo, en el orden de las ventas. */
  lines: Record<ProfitLineType, ProfitLine[]>;
  commissions: ProfitCommission[];
  /** Los totales, con la fórmula única de la utilidad de una venta. */
  totals: SaleProfit;
  salesCount: number;
}

/** Los gastos del período que restan de la utilidad (los mismos del cierre de mes). */
export type PeriodExpenses = Pick<MonthFigures, 'expensesMisc' | 'expensesLunch' | 'expensesFees' | 'expensesBills' | 'expensesFreight' | 'discrepancy'>;

const isProfitType = (type: string): type is ProfitLineType => (PROFIT_LINE_TYPES as readonly string[]).includes(type);

/** Lo que se descuenta de una línea (ver `ProfitLine.cost`). */
function costOf(line: ProfitSaleLine, type: ProfitLineType): number | null {
  if (type === 'LABOR') return line.mechanicShare;
  if (type === 'USED_PART') return 0;
  return line.unitCost === null ? null : line.unitCost * line.quantity;
}

function profitLine(sale: ProfitSale, line: ProfitSaleLine, type: ProfitLineType): ProfitLine {
  const cost = costOf(line, type);
  // La ganancia de cada línea con la misma fórmula de la venta: así las líneas suman exactamente los totales.
  const { real } = savedSaleProfit({
    lines: [line],
    laborTotal: type === 'LABOR' ? line.lineTotal : 0,
    mechanicTotal: type === 'LABOR' ? line.mechanicShare : 0,
    commission: 0,
  });
  return {
    saleId: sale.id,
    saleCode: sale.code,
    onCredit: sale.total > sale.paidTotal,
    name: line.name,
    detail: line.detail,
    quantity: line.quantity,
    sold: line.lineTotal,
    listPrice: type === 'PRODUCT' ? line.listPrice : null,
    cost,
    profit: real,
  };
}

/** La ganancia de varias ventas, línea por línea y con sus totales. */
export function buildProfitDetail(sales: readonly ProfitSale[]): ProfitDetail {
  const lines: Record<ProfitLineType, ProfitLine[]> = { PRODUCT: [], USED_PART: [], OUTSIDE_PART: [], LABOR: [] };
  for (const sale of sales) {
    for (const line of sale.lines) if (isProfitType(line.type)) lines[line.type].push(profitLine(sale, line, line.type));
  }
  return {
    lines,
    commissions: sales.filter((s) => s.commission > 0).map((s) => ({ saleId: s.id, saleCode: s.code, total: s.total, amount: s.commission })),
    totals: totalProfit(sales.map(savedSaleProfit)),
    salesCount: sales.length,
  };
}

/**
 * Las cifras con que se calcula la utilidad (las del cierre de mes). Los repuestos comprados por fuera van con los de segunda; su
 * compra NO es un gasto: su costo ya está descontado en su ganancia (si también restara como gasto, se descontaría dos veces).
 */
export const periodFigures = (totals: SaleProfit, expenses: PeriodExpenses): MonthFigures => ({
  productsProfit: totals.productsProfit,
  usedParts: totals.usedParts + totals.outsideParts,
  laborShop: totals.laborShop,
  commissions: totals.commission,
  ...expenses,
});

/** Lo que hará el cierre de un día abierto y aún no está en los libros: el almuerzo y el descuadre según lo contado. */
export interface PendingClose {
  lunch: number;
  discrepancy: number;
}

/** La utilidad del día: la misma fórmula del mes, con lo que hará el cierre si el día sigue abierto. */
export function dayUtility(totals: SaleProfit, expenses: PeriodExpenses, pending: PendingClose = { lunch: 0, discrepancy: 0 }): number {
  return monthUtility(
    periodFigures(totals, {
      ...expenses,
      expensesLunch: expenses.expensesLunch + pending.lunch,
      discrepancy: expenses.discrepancy + pending.discrepancy,
    }),
  );
}
