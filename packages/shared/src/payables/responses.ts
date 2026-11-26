/**
 * Tipos de las respuestas de `/payables` (cuentas por pagar), M-14 de AUDITORIA.md: la API declara que devuelve estos tipos y
 * la web los importa de aquí, así un campo renombrado o quitado hace fallar `tsc` en vez de la pantalla.
 */
import type { AccountKind } from '../sales/constants';
import type { PayableKind, PayableStatus, RecurringKind } from './constants';

/** Una factura por pagar, como la arma el serializador de la API. */
export interface Payable {
  id: string;
  kind: PayableKind;
  description: string;
  reference: string | null;
  supplier: { id: string; name: string } | null;
  purchaseOrderId: string | null;
  period: string | null;
  amount: number;
  paidTotal: number;
  balance: number;
  dueDate: string | null;
  /** La fecha impresa en la factura del proveedor (la usa el libro fiscal; null = el día en que se registró). */
  invoiceDate: string | null;
  status: PayableStatus;
  createdAt: string;
  voidedAt: string | null;
  voidReason: string | null;
}

/** Una factura en la lista: también trae los días que faltan y si la plata alcanza para ella. */
export interface PayableItem extends Payable {
  /** Días hasta la fecha límite (negativo = vencida). */
  daysToDue: number | null;
  /** Si la plata de los libros alcanza para esta factura (primero la que vence antes). null antes de los saldos iniciales. */
  reach: { covered: boolean; shortfall: number } | null;
}

export interface PayablesList {
  today: string;
  items: PayableItem[];
  summary: {
    openCount: number;
    openTotal: number;
    overdueTotal: number;
    soonTotal: number;
    available: number | null;
    /** El costo de lo vendido este mes: la plata destinada a pagar las facturas de los proveedores. */
    soldCostThisMonth: number;
  };
  accounts: Array<{ id: string; name: string; kind: AccountKind; balance: number }>;
}

/** El detalle de una factura: sus pagos (sin los datos de la lista). */
export interface PayableDetail extends Payable {
  payments: Array<{ id: string; day: string; amount: number; note: string | null; account: string; user: string }>;
}

export interface RecurringBillRow {
  id: string;
  name: string;
  kind: RecurringKind;
  amount: number;
  dueDay: number;
  isActive: boolean;
}

export interface PayableAlerts {
  overdue: number;
  dueSoon: number;
  days: number;
  items: Array<{ id: string; description: string; dueDate: string | null; balance: number; daysToDue: number | null }>;
}
