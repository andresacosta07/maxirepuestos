const FORMULA_START = /^[=+\-@\t\r]/;

/**
 * Inyección de fórmulas en hojas de cálculo: una celda de texto que empieza con = + - @ no debe leerse como fórmula (se le
 * antepone un apóstrofo). La usan todas las exportaciones a Excel (B-19 de AUDITORIA.md: vive en common/, no en inventario).
 */
export function safeCell(value: string | null): string | null {
  return value !== null && FORMULA_START.test(value) ? `'${value}` : value;
}
