import type { CollectedReconciliation } from '@maxi/shared';

export interface ReconciliationTerm {
  /** '' = el primer término (lo vendido). */
  sign: '' | '+' | '−';
  label: string;
  amount: number;
}

/**
 * El cuadre en palabras, solo con lo que aplica en el período: «Vendido − quedó a crédito + abonos de días anteriores + pagado en
 * ventas anuladas − comisión Mercado Libre», cuyo resultado es lo que entró a las cuentas.
 */
export function reconciliationTerms(r: CollectedReconciliation): ReconciliationTerm[] {
  const terms: ReconciliationTerm[] = [{ sign: '', label: 'Vendido', amount: r.sold }];
  if (r.credit > 0) terms.push({ sign: '−', label: 'quedó a crédito', amount: r.credit });
  if (r.earlier > 0) terms.push({ sign: '+', label: 'abonos de ventas de días anteriores', amount: r.earlier });
  if (r.voided > 0) terms.push({ sign: '+', label: 'pagado en ventas anuladas (se devuelve en el cierre)', amount: r.voided });
  if (r.fees > 0) terms.push({ sign: '−', label: 'comisión Mercado Libre', amount: r.fees });
  return terms;
}
