/**
 * La cantidad que se escribe en una línea de la venta (2026-12-01): antes, al borrar el número el campo volvía a 1 al instante y
 * no dejaba escribir otro. Ahora el campo puede quedar vacío mientras se escribe; solo los dígitos cuentan.
 */

/** Deja solo dígitos (sin ceros a la izquierda) para que el campo muestre lo que la persona escribe. */
export function quantityDigits(text: string): string {
  return text.replace(/\D/g, '').replace(/^0+/, '').slice(0, 5);
}

/** La cantidad que vale para la venta: entre 1 y el máximo (el stock). Vacío o 0 = null, todavía no hay cantidad. */
export function quantityValue(digits: string, max: number): number | null {
  if (digits === '') return null;
  return Math.min(Math.max(Number(digits), 1), Math.max(max, 1));
}
