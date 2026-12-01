import { ownMarginProblem } from '../../lib/percent';

/** Pesos enteros escritos solo con dígitos ("300.000" sería ambiguo). Vacío = undefined; con otros caracteres = NaN. */
export const pesosText = (text: string): number | undefined => (text.trim() === '' ? undefined : /^\d+$/.test(text.trim()) ? Number(text.trim()) : NaN);

/** Un número entero escrito (cantidades, mínimo, objetivo). Vacío o inválido = NaN. */
export const wholeText = (text: string): number => (/^\d+$/.test(text.trim()) ? Number(text.trim()) : NaN);

/** Los campos que tienen en común crear y editar un producto. */
export interface ProductFields {
  brandId: string;
  ref: string;
  application: string;
  costGross: string;
  stockMin: string;
  targetStock: string;
  useGlobal: boolean;
  margin: string;
}

/**
 * Lo que falta o está mal en los campos comunes de crear y editar un producto, en palabras para el aviso «Falta: …» (B-20 de
 * AUDITORIA.md: antes cada formulario tenía su copia). La API vuelve a validar todo con el Zod de packages/shared.
 */
export function productFieldProblems(f: ProductFields): string[] {
  const problems: string[] = [];
  if (!f.brandId) problems.push('la marca');
  if (!f.ref.trim()) problems.push('la referencia');
  if (!f.application.trim()) problems.push('la aplicación');
  const cost = pesosText(f.costGross);
  if (cost === undefined || Number.isNaN(cost)) problems.push('el precio bruto (solo números, sin puntos)');
  const [min, target] = [wholeText(f.stockMin), wholeText(f.targetStock)];
  if (Number.isNaN(min) || Number.isNaN(target) || target < min) problems.push('el stock (el objetivo no puede ser menor que el mínimo)');
  if (ownMarginProblem(f.useGlobal, f.margin)) problems.push('la utilidad propia');
  return problems;
}
