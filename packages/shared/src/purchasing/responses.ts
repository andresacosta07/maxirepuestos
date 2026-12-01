/**
 * Tipos de las respuestas de `/purchase-orders` (sugerencias y pedidos), M-14 de AUDITORIA.md: la API declara que devuelve estos
 * tipos y la web los importa de aquí, así un campo renombrado o quitado hace fallar `tsc` en vez de la pantalla.
 */
import type { StockStatus } from '../inventory/stock-status';
import type { Named, OpenOrderRef, Supplier } from '../responses';
import type { OrderStatus } from './schemas';

export interface Suggestion {
  productId: string;
  sku: string;
  brand: string;
  ref: string;
  application: string;
  category: string;
  position: string | null;
  side: string | null;
  stockOnHand: number;
  stockMin: number;
  targetStock: number;
  stockStatus: StockStatus;
  shortfall: number;
  onOrder: number;
  openOrders: OpenOrderRef[];
  suggestedQuantity: number;
  /** true cuando lo ya pedido alcanza para llegar al objetivo. */
  covered: boolean;
  costGross: number | null;
  /** La última venta o salida manual (no anulada) de los últimos RECENT_DEMAND_DAYS días; null = no tuvo. */
  lastConsumedAt: string | null;
  /** true = se acabó o bajó por ventas recientes (va marcado); false = agotado de antes, mercancía quieta (va sin marcar). */
  recentDemand: boolean;
}

export interface SuggestionGroup {
  supplier: Named | null;
  items: Suggestion[];
}

export interface Suggestions {
  groups: SuggestionGroup[];
  totalProducts: number;
}

export interface OrderSummary {
  id: string;
  number: number;
  code: string;
  status: OrderStatus;
  supplier: Named;
  createdAt: string;
  lineCount: number;
  unitsOrdered: number;
  unitsReceived: number;
}

export interface OrderLine {
  id: string;
  productId: string;
  sku: string;
  brand: string;
  ref: string;
  application: string;
  category: string;
  position: string | null;
  side: string | null;
  quantityOrdered: number;
  quantityReceived: number;
  pending: number;
  /** El proveedor no enviará el resto. */
  isClosed: boolean;
  unitCost: number | null;
  stockOnHand: number;
  stockMin: number;
  targetStock: number;
  stockStatus: StockStatus;
}

export interface OrderDetail {
  id: string;
  number: number;
  code: string;
  status: OrderStatus;
  notes: string | null;
  supplier: Supplier;
  createdBy: string;
  createdAt: string;
  receivedAt: string | null;
  cancelledAt: string | null;
  lines: OrderLine[];
  totals: { units: number; received: number; estimatedCost: number };
}
