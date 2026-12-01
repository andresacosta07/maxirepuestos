/** 0.45 -> "45", 0.155 -> "15,5" (what the user sees in a percentage field). */
export function fractionToText(fraction: number | null | undefined): string {
  if (fraction === null || fraction === undefined) return '';
  return String(Math.round(fraction * 10_000) / 100).replace('.', ',');
}

/** "45" or "15,5" -> 0.45 / 0.155. Empty -> undefined; invalid or negative -> NaN. */
export function textToFraction(text: string): number | undefined {
  if (text.trim() === '') return undefined;
  const value = Number(text.trim().replace(',', '.'));
  return Number.isFinite(value) && value >= 0 ? Math.round(value * 100) / 10_000 : NaN;
}

/** The largest margin the system accepts (1000 %). */
export const MAX_MARGIN = 10;

/** ¿Sirve la utilidad propia escrita? (vacía cuenta como faltante). Con «Usar configuración global» no se revisa. */
export function ownMarginProblem(useGlobal: boolean, margin: string): boolean {
  if (useGlobal) return false;
  const value = textToFraction(margin);
  return value === undefined || Number.isNaN(value) || value > MAX_MARGIN;
}
