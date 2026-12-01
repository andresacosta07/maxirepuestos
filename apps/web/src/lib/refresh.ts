import type { QueryClient } from '@tanstack/react-query';

/**
 * Los datos del negocio que dependen unos de otros (M-7 de AUDITORIA.md). Una venta cambia el stock, el número de «Pedidos», las
 * ventas realizadas, la caja y el libro fiscal; recibir un pedido crea una factura en Cuentas por pagar; pagar una factura cambia
 * la caja… Antes cada acción refrescaba su propia lista y siempre faltaba algo. Ahora, después de CUALQUIER acción del negocio,
 * se marcan como desactualizados TODOS: solo se vuelven a pedir los que están en pantalla (los demás, cuando se abran).
 * La prueba refresh.test.ts exige que toda consulta de la web esté aquí o en CONFIG_KEYS.
 */
export const BUSINESS_KEYS = [
  // Inventario y pedidos
  'products',
  'product',
  'movements',
  'price-history',
  'suggestions',
  'orders',
  'order',
  'catalogs',
  // Lo que ve el vendedor
  'seller-products',
  'seller-product',
  'seller-filters',
  // Ventas
  'sales',
  'sale',
  'sale-profit',
  'sales-collected',
  'sales-register',
  // Dinero
  'cash',
  'payables',
  'fiscal-book',
  // Tablero (se recalcula con cualquier venta, movimiento o cambio de precio)
  'dashboard',
] as const;

/**
 * Consultas que NO dependen de las acciones del negocio (configuración, usuarios, copias, cálculos en vivo): cada una se refresca
 * en su propia pantalla.
 */
export const CONFIG_KEYS = ['rules', 'users', 'backups', 'sales-config', 'sale-options', 'price-check'] as const;

/** Marca como desactualizados todos los datos del negocio (ver BUSINESS_KEYS). */
export function refreshBusinessData(client: QueryClient): void {
  for (const key of BUSINESS_KEYS) void client.invalidateQueries({ queryKey: [key] });
}
