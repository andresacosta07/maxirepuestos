/**
 * Tipos de las RESPUESTAS de la API que usa la web (M-14 de AUDITORIA.md). Los serializadores de la API declaran que devuelven
 * estos tipos y la web los importa de aquí: si la API renombra o quita un campo, `tsc` falla en la API (o en la web) en vez de
 * aparecer el error solo en pantalla.
 */
import type { MovementType } from './inventory/kardex';
import type { StockStatus } from './inventory/stock-status';
import type { SaleChannel, SaleLineType, SaleStatus } from './sales/constants';
import type { SaleProfit } from './sales/profit';

export interface Named {
  id: string;
  name: string;
}

/** Un proveedor con sus datos de contacto (los antiguos pueden no tenerlos). */
export interface Supplier extends Named {
  email: string | null;
  phone: string | null;
  contactName: string | null;
  /** Proveedor de contado: no da crédito, sus pedidos se pagan al hacerlos. */
  prepaid: boolean;
}

/** Una página de una lista paginada en el servidor. */
export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ProductLocation {
  id: string;
  code: string;
  isPrimary: boolean;
}

export interface OpenOrderRef {
  id: string;
  number: number;
  pending: number;
}

// ---------- Inventario (solo ADMIN: trae costos) ----------

export interface Product {
  id: string;
  sku: string;
  barcode: string | null;
  category: Named & { skuPrefix: string; requiresPosition: boolean; requiresSide: boolean };
  brand: Named;
  supplier: Named | null;
  manufacturerRef: string;
  applicationText: string;
  position: Named | null;
  side: Named | null;
  locations: ProductLocation[];
  costGross: number | null;
  costNet: number | null;
  costWithIva: number | null;
  salePrice: number;
  profitAmount: number | null;
  profitPct: number | null;
  /** La utilidad PROPIA del producto; null = sigue la de su categoría o la general. */
  ownMarginPct: number | null;
  stockOnHand: number;
  stockMin: number;
  targetStock: number;
  stockStatus: StockStatus;
  shortfall: number;
  lowStock: boolean;
  /** Unidades que faltan por llegar de pedidos abiertos (0 = sin pedido). */
  onOrder: number;
  openOrders: OpenOrderRef[];
  isActive: boolean;
  /** Sus ventas van al libro fiscal. */
  fiscalBook: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Movement {
  id: string;
  type: MovementType;
  quantity: number;
  signedDelta: number;
  stockBefore: number;
  stockAfter: number;
  reason: string;
  user: string;
  createdAt: string;
}

/** Un movimiento del historial global también dice de qué producto es. */
export interface MovementEntry extends Movement {
  productId: string;
  sku: string | null;
  brand: string | null;
  ref: string | null;
  category: string | null;
  application: string | null;
  position: string | null;
  side: string | null;
  referenceType: string | null;
  referenceId: string | null;
}

// ---------- Catálogo del vendedor (sin costos) ----------

/** Lo que el vendedor puede ver de un producto: sin costo, descuento, IVA, utilidad ni proveedor (el proveedor solo en el detalle). */
export interface SellerProduct {
  id: string;
  sku: string;
  barcode: string | null;
  category: Named;
  brand: Named;
  manufacturerRef: string;
  applicationText: string;
  position: Named | null;
  side: Named | null;
  locations: ProductLocation[];
  salePrice: number;
  stockOnHand: number;
  inStock: boolean;
  /** Solo SOLD_OUT / LOW / OK: los números de mínimo y objetivo nunca se envían al vendedor. */
  stockStatus: 'SOLD_OUT' | 'LOW' | 'OK';
  /** Unidades por llegar de un pedido ya hecho. */
  onOrder: number;
}

export interface SellerProductDetail extends SellerProduct {
  supplier: Named | null;
}

// ---------- Ventas (nunca con costos) ----------

/** Una venta en el historial (sin líneas ni pagos: los trae el detalle). */
export interface SaleSummary {
  id: string;
  code: string;
  createdAt: string;
  status: SaleStatus;
  seller: string;
  customerName: string | null;
  customerPhone: string | null;
  vehiclePlate: string | null;
  vehicleModel: string | null;
  total: number;
  laborTotal: number;
  mechanicTotal: number;
  paidTotal: number;
  channel: SaleChannel;
  /** Lo que se quedó el marketplace (0 en el local). */
  commission: number;
  balance: number;
  /** Cómo se pagó: el total por cuenta de todos sus pagos (lo que pagó el cliente). */
  paidBy: Array<{ accountId: string; account: string; amount: number }>;
}

export interface SaleDetailLine {
  id: string;
  type: SaleLineType;
  productId: string | null;
  description: string;
  /** Lo que se muestra en grande: en un repuesto, categoría y aplicación (productName); en lo demás, la descripción. */
  name: string;
  /** Repuesto: marca, referencia, posición y lado, en pequeño (productDetail). Lo demás: null. */
  detail: string | null;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  mechanicShare: number;
}

export interface SaleDetailPayment {
  id: string;
  amount: number;
  createdAt: string;
  account: Named;
  user: string;
}

/**
 * Plata que una venta con repuestos comprados por fuera movió de las cuentas: la compra y su devolución al proveedor (si se anuló
 * la venta). Es solo para el equipo: NUNCA va en el comprobante del cliente.
 */
export interface SaleCashMovement {
  id: string;
  kind: 'PURCHASE' | 'RETURN';
  /** La cuenta de la compra. */
  account: string;
  /** Siempre positivo. */
  amount: number;
  note: string | null;
  day: string;
  createdAt: string;
  voided: boolean;
}

/** Una venta completa (al registrarla, en su detalle, al abonar o anular). */
export interface SaleDetail extends SaleSummary {
  number: number;
  mechanic: Named | null;
  notes: string | null;
  /** La mitad de la mano de obra que queda en el taller. */
  shopLaborTotal: number;
  voidedAt: string | null;
  voidReason: string | null;
  lines: SaleDetailLine[];
  payments: SaleDetailPayment[];
  /** Movimientos de caja que hizo la venta (vacío si no tuvo repuestos comprados por fuera). */
  cashMovements: SaleCashMovement[];
}

/** La utilidad real de una venta (solo ADMIN: usa el costo guardado en cada línea). */
export interface SaleProfitResponse extends SaleProfit {
  status: SaleStatus;
  channel: SaleChannel;
}
