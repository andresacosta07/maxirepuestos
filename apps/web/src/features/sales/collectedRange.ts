/**
 * El período de «Cobrado» en «Ventas realizadas»: el de los filtros de fecha; sin fechas, HOY. Con solo «desde», hasta hoy;
 * con solo «hasta», ese día. Fechas al revés = null (no se pide nada; la pantalla ya avisa el error).
 */
export function collectedRange(from: string, to: string, today: string): { from: string; to: string } | null {
  const range = from && to ? { from, to } : from ? { from, to: today } : to ? { from: to, to } : { from: today, to: today };
  return range.from <= range.to ? range : null;
}
