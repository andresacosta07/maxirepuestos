/**
 * Pedidos DE CONTADO (2026-12-09, decisión del usuario): al proveedor que no da crédito se le paga al hacer el pedido, antes de que
 * llegue la mercancía. La factura del pedido nace con el pedido y lleva esta marca en su descripción (así se distingue de la que el
 * sistema estima al recibir y de las que el dueño hace a mano).
 */
export const PREPAID_MARK = '(DE CONTADO)';

/** «PEDIDO PED-000012 (DE CONTADO)». */
export const prepaidBillDescription = (orderCode: string): string => `PEDIDO ${orderCode} ${PREPAID_MARK}`;

export const isPrepaidBill = (description: string): boolean => description.endsWith(PREPAID_MARK);

export interface PrepaidOrderLine {
  quantityOrdered: number;
  quantityReceived: number;
  /** El proveedor ya no enviará el resto («No llegó» o «No enviarán el resto»). */
  isClosed: boolean;
  /** Costo de referencia del producto al pedir (solo pesa la proporción); null = sin costo. */
  unitCost: number | null;
}

/**
 * Cuánto debe devolver el proveedor de un pedido pagado de contado: lo pagado menos lo que vale lo que sí llegó. Lo que vale lo que
 * llegó sale de la factura repartida en proporción al costo de cada producto (si ningún producto tiene costo, por unidades). Solo
 * cuenta como «no llegará» lo de las líneas cerradas o, si el pedido está (o quedaría) cancelado, todo lo pendiente; lo que aún
 * puede llegar no se cobra. Nunca es negativo: si se pagó menos que lo que llegó, el proveedor no debe nada.
 */
export function supplierOwes(input: { amount: number; paid: number; cancelled: boolean; lines: readonly PrepaidOrderLine[] }): number {
  const withCost = input.lines.some((l) => (l.unitCost ?? 0) > 0);
  const weight = (l: PrepaidOrderLine) => (withCost ? (l.unitCost ?? 0) : 1);
  const missing = (l: PrepaidOrderLine) => (input.cancelled || l.isClosed ? Math.max(0, l.quantityOrdered - l.quantityReceived) : 0);
  const total = input.lines.reduce((sum, l) => sum + weight(l) * l.quantityOrdered, 0);
  if (total <= 0) return 0;
  const lost = input.lines.reduce((sum, l) => sum + weight(l) * missing(l), 0);
  const arrivedValue = Math.round((input.amount * (total - lost)) / total);
  return Math.max(0, input.paid - arrivedValue);
}
