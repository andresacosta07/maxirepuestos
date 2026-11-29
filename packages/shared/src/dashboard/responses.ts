/**
 * La respuesta de `GET /dashboard` (solo ADMIN: trae costos y utilidad). La API declara que devuelve este tipo y la web lo usa.
 */
import type { Named } from '../responses';
import type { Granularity, InventoryValue, SalesKpis, SeriesPoint } from './calc';

/** Lo que identifica a un repuesto en las listas del tablero. */
export interface DashboardProduct {
  id: string;
  sku: string;
  brand: string;
  ref: string;
  application: string;
  category: string;
  position: string | null;
  side: string | null;
  supplier: string | null;
  isActive: boolean;
}

export interface DashboardCategorySales {
  category: Named;
  units: number;
  revenue: number;
  profit: number;
  /** Su repuesto más vendido en el período. */
  top: { product: DashboardProduct; units: number };
}

export interface DashboardTopProduct {
  product: DashboardProduct;
  units: number;
  revenue: number;
  profit: number;
  /** Stock de HOY (para decidir el pedido). */
  stock: number;
  onOrder: number;
  perDay: number;
  coverageDays: number | null;
}

export interface DashboardRestockItem extends DashboardTopProduct {
  suggested: number;
}

export interface DashboardIdleItem {
  product: DashboardProduct;
  /** Unidades en la fecha consultada. */
  stock: number;
  /** stock × costo con IVA: la plata quieta en ese repuesto. */
  capital: number;
}

export interface Dashboard {
  range: {
    from: string;
    to: string;
    days: number;
    previousFrom: string;
    previousTo: string;
    granularity: Granularity;
  };
  /** La categoría filtrada (null = todas). */
  category: Named | null;
  /** El valor de la mercancía al final del día `to` (unidades del kardex, precios actuales). */
  inventory: InventoryValue & { asOf: string };
  sales: {
    current: SalesKpis;
    previous: SalesKpis;
    series: SeriesPoint[];
    byCategory: DashboardCategorySales[];
  };
  /** Los 10 más vendidos en unidades. */
  topProducts: DashboardTopProduct[];
  /** Qué pedir según lo que se vende: los más urgentes primero (menos días de stock). */
  restock: { coverDays: number; total: number; items: DashboardRestockItem[] };
  /** Repuestos con unidades que no se vendieron en el período (plata quieta): los de más capital primero. */
  idle: { count: number; units: number; capital: number; items: DashboardIdleItem[] };
}
