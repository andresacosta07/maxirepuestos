/**
 * Tipos de las respuestas de `/cash` (cierre del día y del mes), M-14 de AUDITORIA.md: la API declara que devuelve estos tipos
 * y la web los importa de aquí, así un campo renombrado o quitado hace fallar `tsc` en vez de la pantalla.
 */
import type { AccountKind } from '../sales/constants';
import type { CashDayStatus, CashEntrySource, CashEntryType } from './constants';
import type { PeriodExpenses, ProfitDetail } from './profit-detail';

export interface CashAccount {
  id: string;
  name: string;
  kind: AccountKind;
  isActive: boolean;
}

export interface UnconfiguredOverview {
  configured: false;
  lunchAmount: number;
  investmentKeep: number;
  accounts: CashAccount[];
}

export interface ConfiguredOverview {
  configured: true;
  openingDate: string;
  lunchAmount: number;
  /** Lo que se queda en el negocio al cerrar un mes. */
  investmentKeep: number;
  accounts: Array<CashAccount & { balance: number; discrepancy: number }>;
  totalAsset: number;
  /** Negativo = falta plata; positivo = sobra. La suma de las diferencias de todos los días. */
  discrepancyTotal: number;
  lastClosedDay: string | null;
  nextDay: string;
  pendingDays: number;
  today: string;
  recentDiscrepancies: Array<{ id: string; day: string; accountName: string; amount: number; note: string | null; source: CashEntrySource }>;
}

export type CashOverview = UnconfiguredOverview | ConfiguredOverview;

export interface DayAccount extends CashAccount {
  openingBalance: number;
  salesIn: number;
  /**
   * Entradas y salidas del día que NO hizo el cierre del día: las escritas a mano, los pagos de facturas y los pagos del cierre de
   * mes. Son las mismas que el servidor suma al cerrar (junto con lo que hace el cierre).
   */
  manualIn: number;
  manualOut: number;
  /** Las cifras guardadas de un día cerrado. */
  snapshot: { otherIn: number; out: number; expected: number; counted: number; difference: number } | null;
}

export interface DayEntry {
  id: string;
  type: CashEntryType;
  accountId: string;
  accountName: string;
  amount: number;
  note: string | null;
  groupId: string | null;
  source: CashEntrySource;
  createdBy: string;
  createdAt: string;
}

export interface DayView {
  day: string;
  status: CashDayStatus;
  isSaturday: boolean;
  lunchAmount: number;
  canClose: boolean;
  blockedReason: string | null;
  canReopen: boolean;
  /** Por qué este día cerrado no se puede reabrir ahora: su mes está cerrado. */
  reopenBlockedByMonth: string | null;
  accounts: DayAccount[];
  entries: DayEntry[];
  sales: { count: number; total: number; labor: number; mechanic: number; creditCount: number; creditPending: number };
  /** Lo que Mercado Libre se quedó en comisiones de los pagos del día (a las cuentas entró el neto). */
  marketplaceFees: number;
  /**
   * Ventas hechas y anuladas el MISMO día, con lo que movieron por cuenta. Solo para mostrar: la pantalla resta lo que se cancela
   * entre sí (pago ↔ devolución al cliente, compra ↔ devolución de la compra) para que se vean como si nunca hubieran pasado.
   */
  cancelledSales: Array<{
    saleId: string;
    paid: Array<{ accountId: string; amount: number }>;
    purchases: Array<{ accountId: string; amount: number }>;
    returns: Array<{ accountId: string; amount: number }>;
    refunds: Array<{ accountId: string; amount: number }>;
  }>;
  mechanics: Array<{ mechanicId: string; name: string; amount: number; salesCount: number }>;
  /**
   * Ventas anuladas por devolver. `paidAccountId` = la cuenta donde más plata entró de esa venta: la devolución sale de ahí por
   * defecto (la persona puede elegir otra). null si no se pudo saber.
   */
  refunds: Array<{ saleId: string; code: string; customerName: string | null; amount: number; paidAccountId: string | null }>;
  receivable: { count: number; balance: number };
  /**
   * La ganancia del día línea por línea (ventas de este día no anuladas, aunque hayan quedado a crédito) y los gastos registrados
   * que restan de la utilidad. Con el día abierto, el almuerzo y el descuadre del cierre aún no están (la pantalla los suma).
   */
  profit: DayProfit;
  closed: { closedAt: string | null; closedBy: string | null; totalAsset: number; discrepancy: number } | null;
}

export interface DayProfit extends ProfitDetail {
  expenses: PeriodExpenses;
}

export interface MonthFiguresView {
  productsProfit: number;
  usedParts: number;
  laborShop: number;
  commissions: number;
  expensesMisc: number;
  expensesLunch: number;
  expensesFees: number;
  expensesBills: number;
  expensesFreight: number;
  expenses: number;
  discrepancy: number;
}

export interface MonthView {
  month: string;
  status: 'OPEN' | 'CLOSED';
  canClose: boolean;
  blockedReason: string | null;
  payoutDay: string;
  canReopen: boolean;
  bonusMonth: boolean;
  investmentKeep: number;
  figures: MonthFiguresView;
  utility: number;
  kept: number;
  distributable: number;
  closed: {
    day: string;
    utility: number;
    investmentKept: number;
    sellerPay: number;
    mechanicBonus: number;
    ownerPay: number;
    closedAt: string | null;
    reopenCount: number;
  } | null;
}

export interface MonthRow {
  month: string;
  utility: number;
  investmentKept: number;
  sellerPay: number;
  mechanicBonus: number;
  ownerPay: number;
  closedAt: string | null;
  reopenCount: number;
}

export interface CloseRow {
  day: string;
  closedAt: string | null;
  closedBy: string | null;
  totalAsset: number;
  discrepancy: number;
  reopenCount: number;
}
