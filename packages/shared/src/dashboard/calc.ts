/**
 * Cálculos del TABLERO (funciones puras, con pruebas). La API arma los datos de la base y los pasa por aquí; la web solo los
 * muestra. Todo el dinero en pesos enteros.
 */
import { addDays, daysBetween } from '../cash/calc';
import { savedSaleProfit, totalProfit } from '../sales/profit';

// ---------- Valor de la mercancía ----------

/** Un producto con las unidades que tenía en la fecha consultada (de su kardex) y sus precios actuales. */
export interface StockItem {
  categoryId: string;
  categoryName: string;
  units: number;
  costGross: number | null;
  costWithIva: number | null;
  salePrice: number;
}

export interface StockValue {
  /** Productos con al menos una unidad. */
  products: number;
  units: number;
  /** Unidades × precio bruto (lo que dice la lista del proveedor). */
  grossValue: number;
  /** Unidades × costo con IVA (lo que realmente costó). */
  costValue: number;
  /** Unidades × precio de venta (lo que entraría si se vende todo). */
  saleValue: number;
  /** saleValue − costValue: lo que se ganaría vendiendo todo. */
  potentialProfit: number;
}

export interface CategoryStockValue extends StockValue {
  categoryId: string;
  categoryName: string;
}

export interface InventoryValue extends StockValue {
  /** Productos con unidades pero sin precio bruto/costo registrado (su costo cuenta como 0: el valor real es mayor). */
  missingCost: number;
  /** De mayor a menor valor de venta. */
  byCategory: CategoryStockValue[];
}

const emptyValue = (): StockValue => ({ products: 0, units: 0, grossValue: 0, costValue: 0, saleValue: 0, potentialProfit: 0 });

function addItem(value: StockValue, item: StockItem): void {
  value.products += 1;
  value.units += item.units;
  value.grossValue += item.units * (item.costGross ?? 0);
  value.costValue += item.units * (item.costWithIva ?? 0);
  value.saleValue += item.units * item.salePrice;
  value.potentialProfit = value.saleValue - value.costValue;
}

/** Cuánto vale la mercancía (solo productos con unidades), en total y por categoría. */
export function inventoryValue(items: readonly StockItem[]): InventoryValue {
  const total = emptyValue();
  const byCategory = new Map<string, CategoryStockValue>();
  let missingCost = 0;
  for (const item of items) {
    if (item.units <= 0) continue;
    addItem(total, item);
    if (item.costGross === null || item.costWithIva === null) missingCost += 1;
    const category = byCategory.get(item.categoryId) ?? { categoryId: item.categoryId, categoryName: item.categoryName, ...emptyValue() };
    addItem(category, item);
    byCategory.set(item.categoryId, category);
  }
  return { ...total, missingCost, byCategory: [...byCategory.values()].sort((a, b) => b.saleValue - a.saleValue) };
}

// ---------- Ventas ----------

/** Una línea de una venta, con la categoría ACTUAL de su producto (null si no es un repuesto del inventario). */
export interface DashLine {
  type: string;
  productId: string | null;
  categoryId: string | null;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  /** El costo con IVA guardado al vender; null = el producto no tenía costo (cuenta como 0). */
  unitCost: number | null;
}

/** Una venta NO anulada, con su día de Bogotá. */
export interface DashSale {
  day: string;
  total: number;
  paidTotal: number;
  laborTotal: number;
  mechanicTotal: number;
  commission: number;
  lines: readonly DashLine[];
}

export interface SalesKpis {
  /** Lo vendido (con una categoría: solo lo de sus repuestos). */
  revenue: number;
  /** La utilidad real (la misma fórmula del cierre de mes; con una categoría: lo que ganaron sus repuestos). */
  profit: number;
  /** profit / revenue; null sin ventas. */
  marginPct: number | null;
  salesCount: number;
  /** revenue / salesCount; null sin ventas. */
  avgTicket: number | null;
  /** Unidades de repuestos del inventario vendidas. */
  unitsSold: number;
  /** Lo vendido en repuestos del inventario. */
  productsRevenue: number;
  /** Mano de obra cobrada (completa: mecánico + taller). Con una categoría: 0. */
  labor: number;
  /** Repuestos de segunda. Con una categoría: 0. */
  usedParts: number;
  /** Lo que los clientes todavía deben de estas ventas. Con una categoría: 0. */
  receivable: number;
  /** Comisiones de Mercado Libre. Con una categoría: 0. */
  commissions: number;
}

const ratio = (part: number, whole: number): number | null => (whole > 0 ? part / whole : null);
const productLines = (sale: DashSale, categoryId?: string | null): DashLine[] =>
  sale.lines.filter((l) => l.type === 'PRODUCT' && (!categoryId || l.categoryId === categoryId));
const lineProfit = (l: DashLine): number => (l.unitPrice - (l.unitCost ?? 0)) * l.quantity;
const sum = <T>(items: readonly T[], value: (item: T) => number): number => items.reduce((total, item) => total + value(item), 0);

/**
 * Los indicadores de un grupo de ventas. Sin categoría cuenta la venta completa (repuestos, segunda, mano de obra del taller y
 * comisiones, con la misma fórmula de la utilidad de la venta y del cierre de mes). Con una categoría cuenta SOLO las líneas de
 * repuestos de esa categoría: la mano de obra y lo demás no se pueden repartir por categoría.
 */
export function salesKpis(sales: readonly DashSale[], categoryId?: string | null): SalesKpis {
  if (categoryId) {
    const lines = sales.map((s) => productLines(s, categoryId));
    const all = lines.flat();
    const revenue = sum(all, (l) => l.lineTotal);
    const profit = sum(all, lineProfit);
    const salesCount = lines.filter((l) => l.length > 0).length;
    return {
      revenue,
      profit,
      marginPct: ratio(profit, revenue),
      salesCount,
      avgTicket: salesCount > 0 ? Math.round(revenue / salesCount) : null,
      unitsSold: sum(all, (l) => l.quantity),
      productsRevenue: revenue,
      labor: 0,
      usedParts: 0,
      receivable: 0,
      commissions: 0,
    };
  }
  const revenue = sum(sales, (s) => s.total);
  const profit = totalProfit(sales.map(savedSaleProfit));
  const products = sales.flatMap((s) => productLines(s));
  return {
    revenue,
    profit: profit.real,
    marginPct: ratio(profit.real, revenue),
    salesCount: sales.length,
    avgTicket: sales.length > 0 ? Math.round(revenue / sales.length) : null,
    unitsSold: sum(products, (l) => l.quantity),
    productsRevenue: sum(products, (l) => l.lineTotal),
    labor: sum(sales, (s) => s.laborTotal),
    usedParts: profit.usedParts,
    receivable: sum(sales, (s) => s.total - s.paidTotal),
    commissions: profit.commission,
  };
}

/** Cambio contra el período anterior (0.25 = 25 % más). null si antes era 0 (no hay con qué comparar). */
export const changePct = (current: number, previous: number): number | null => (previous > 0 ? (current - previous) / previous : null);

/** El período anterior de la misma duración, justo antes de `from`. */
export function previousRange(from: string, to: string): { from: string; to: string } {
  const days = daysBetween(from, to).length;
  return { from: addDays(from, -days), to: addDays(from, -1) };
}

// ---------- Ventas en el tiempo ----------

export type Granularity = 'DAY' | 'WEEK' | 'MONTH';

/** Con muchos días las barras se agrupan para que se puedan leer: por día hasta 2 meses, por semana hasta 6 y luego por mes. */
export const granularityFor = (days: number): Granularity => (days <= 62 ? 'DAY' : days <= 184 ? 'WEEK' : 'MONTH');

export interface SeriesPoint {
  /** Primer día del grupo (AAAA-MM-DD). */
  from: string;
  /** Último día del grupo dentro del rango. */
  to: string;
  revenue: number;
  profit: number;
  salesCount: number;
}

/** El lunes de la semana de un día. */
function mondayOf(day: string): string {
  const weekday = new Date(`${day}T12:00:00.000Z`).getUTCDay(); // 0 = domingo
  return addDays(day, -((weekday + 6) % 7));
}

const groupKey = (day: string, granularity: Granularity): string =>
  granularity === 'DAY' ? day : granularity === 'WEEK' ? mondayOf(day) : `${day.slice(0, 7)}-01`;

/** Ventas por día, semana o mes en todo el rango (los días sin ventas quedan en 0, para que el eje del tiempo sea parejo). */
export function salesSeries(sales: readonly DashSale[], from: string, to: string, granularity: Granularity, categoryId?: string | null): SeriesPoint[] {
  const points = new Map<string, SeriesPoint>();
  for (const day of daysBetween(from, to)) {
    const key = groupKey(day, granularity);
    const point = points.get(key) ?? { from: day, to: day, revenue: 0, profit: 0, salesCount: 0 };
    point.to = day;
    points.set(key, point);
  }
  const byDay = new Map<string, DashSale[]>();
  for (const sale of sales) byDay.set(sale.day, [...(byDay.get(sale.day) ?? []), sale]);
  for (const [day, daySales] of byDay) {
    const point = points.get(groupKey(day, granularity));
    if (!point) continue;
    const kpis = salesKpis(daySales, categoryId);
    point.revenue += kpis.revenue;
    point.profit += kpis.profit;
    point.salesCount += kpis.salesCount;
  }
  return [...points.values()];
}

// ---------- Por producto y por categoría ----------

export interface ProductSales {
  productId: string;
  categoryId: string | null;
  units: number;
  revenue: number;
  profit: number;
}

/** Lo que vendió cada repuesto del inventario (de mayor a menor en unidades; empate: más vendido en plata). */
export function productSales(sales: readonly DashSale[], categoryId?: string | null): ProductSales[] {
  const byProduct = new Map<string, ProductSales>();
  for (const line of sales.flatMap((s) => productLines(s, categoryId))) {
    if (!line.productId) continue;
    const item = byProduct.get(line.productId) ?? { productId: line.productId, categoryId: line.categoryId, units: 0, revenue: 0, profit: 0 };
    item.units += line.quantity;
    item.revenue += line.lineTotal;
    item.profit += lineProfit(line);
    byProduct.set(line.productId, item);
  }
  return [...byProduct.values()].sort((a, b) => b.units - a.units || b.revenue - a.revenue);
}

export interface CategorySales {
  categoryId: string;
  units: number;
  revenue: number;
  profit: number;
  /** El repuesto más vendido de la categoría (en unidades). */
  topProductId: string;
  topUnits: number;
}

/** Ventas por categoría, de mayor a menor en plata, con su repuesto más vendido. */
export function categorySales(products: readonly ProductSales[]): CategorySales[] {
  const byCategory = new Map<string, CategorySales>();
  // `products` viene ordenado de más a menos vendido: el primero de cada categoría es su repuesto estrella.
  for (const p of products) {
    if (!p.categoryId) continue;
    const item = byCategory.get(p.categoryId) ?? { categoryId: p.categoryId, units: 0, revenue: 0, profit: 0, topProductId: p.productId, topUnits: p.units };
    item.units += p.units;
    item.revenue += p.revenue;
    item.profit += p.profit;
    byCategory.set(p.categoryId, item);
  }
  return [...byCategory.values()].sort((a, b) => b.revenue - a.revenue);
}

// ---------- Cuánto pedir según lo que se vende ----------

export interface Rotation {
  /** Unidades vendidas por día en el período. */
  perDay: number;
  /** Para cuántos días alcanza el stock actual a ese ritmo (null si no se vendió nada). */
  coverageDays: number | null;
  /** Lo que conviene pedir para cubrir `coverDays` días, descontando el stock y lo que ya viene en camino. */
  suggested: number;
}

/**
 * Rotación de un repuesto: con lo que se vendió en el período se calcula el ritmo diario; lo sugerido cubre `coverDays` días
 * (redondeado hacia arriba: nunca se pide de menos) menos el stock y lo ya pedido.
 */
export function rotation(input: { unitsSold: number; days: number; stock: number; onOrder: number; coverDays: number }): Rotation {
  const perDay = input.days > 0 ? input.unitsSold / input.days : 0;
  if (perDay <= 0) return { perDay: 0, coverageDays: null, suggested: 0 };
  // Se quita el ruido de punto flotante antes de redondear hacia arriba (10 / 30 × 30 debe dar 10, no 11).
  const need = Math.ceil(Number((perDay * input.coverDays).toFixed(6)));
  return {
    perDay,
    coverageDays: Math.floor(Math.max(input.stock, 0) / perDay),
    suggested: Math.max(0, need - Math.max(input.stock, 0) - input.onOrder),
  };
}
