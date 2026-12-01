/** Una línea de pedido con lo que se pidió, lo que llegó y si el proveedor ya no enviará el resto. */
export interface OrderLineProgress {
  quantityOrdered: number;
  quantityReceived: number;
  isClosed: boolean;
}

/**
 * Unidades que faltan por llegar de una línea de pedido (B-19 de AUDITORIA.md: una sola regla para todos). Una línea cerrada
 * («no llegó») ya no espera nada, y lo recibido de más nunca da un pendiente negativo.
 */
export const linePending = (line: OrderLineProgress): number => (line.isClosed ? 0 : Math.max(0, line.quantityOrdered - line.quantityReceived));

/** Lo que falta por llegar sumando varias líneas (p. ej. todas las de un producto en pedidos abiertos). */
export const pendingOf = (lines: readonly OrderLineProgress[]): number => lines.reduce((sum, line) => sum + linePending(line), 0);
