import { z } from 'zod';
import { ROUNDING_RULES } from './types';

const id = z.string().trim().min(1).max(64);
const fraction = z.number().min(0, 'Debe ser mayor o igual a 0').max(1, 'Debe ser menor o igual a 100 %');

/** A margin ("utilidad") as a fraction: 0.45 = 45 %. */
export const marginPctSchema = z.number().min(0, 'La utilidad no puede ser negativa').max(10, 'La utilidad máxima es 1000 %');

const generalChangesSchema = z
  .object({
    ivaPct: fraction.optional(),
    roundingRule: z.enum(ROUNDING_RULES).optional(),
    marginPct: marginPctSchema.optional(),
  })
  .strict()
  .refine((v) => v.ivaPct !== undefined || v.roundingRule !== undefined || v.marginPct !== undefined, 'Indica al menos un valor para cambiar');

/**
 * The only changes a user can make to the pricing configuration:
 *  - GENERAL: VAT, rounding and the default margin;
 *  - CATEGORY: the margin of one category (null = remove it, the category follows the general one);
 *  - SUPPLIER: the discount of one supplier (null = remove it);
 *  - RECALCULATE: no value changes; recomputes every price with the current configuration.
 */
const variants = {
  general: z.object({ type: z.literal('GENERAL'), changes: generalChangesSchema }).strict(),
  category: z.object({ type: z.literal('CATEGORY'), id, marginPct: marginPctSchema.nullable() }).strict(),
  supplier: z.object({ type: z.literal('SUPPLIER'), id, discountPct: fraction.nullable() }).strict(),
  recalculate: z.object({ type: z.literal('RECALCULATE') }).strict(),
};

/** Body of POST /pricing/rules/preview. */
export const ruleChangeSchema = z.discriminatedUnion('type', [variants.general, variants.category, variants.supplier, variants.recalculate]);
export type RuleChange = z.infer<typeof ruleChangeSchema>;

const expectedHash = z.string().length(64);

/** Body of POST /pricing/rules/apply: the same change plus the hash returned by the preview. */
export const applyRuleChangeSchema = z.discriminatedUnion('type', [
  variants.general.extend({ expectedHash }),
  variants.category.extend({ expectedHash }),
  variants.supplier.extend({ expectedHash }),
  variants.recalculate.extend({ expectedHash }),
]);
export type ApplyRuleChangeInput = z.infer<typeof applyRuleChangeSchema>;
