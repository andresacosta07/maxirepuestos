import { z } from 'zod';
import { toUpper } from '../inventory/schemas';
import { PAYABLE_KINDS, PAYABLE_STATUSES, RECURRING_KINDS } from './constants';

const id = z.string().trim().min(1).max(64);
const pesos = z.number().int('Usa pesos enteros, sin decimales').min(1, 'Escribe el valor').max(1_000_000_000, 'El valor es demasiado grande');
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida (AAAA-MM-DD)');
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Mes inválido (AAAA-MM)');
const emptyToUndefined = (value: unknown) => (typeof value === 'string' && value.trim() === '' ? undefined : value);
const optionalText = (max: number) => z.preprocess(emptyToUndefined, z.string().trim().max(max).optional());
const description = z.string().trim().min(3, 'Describe la factura o el pago').max(200).transform(toUpper);

export const payableCreateSchema = z
  .object({
    kind: z.enum(PAYABLE_KINDS),
    description,
    reference: optionalText(60),
    supplierId: z.preprocess(emptyToUndefined, id.optional()),
    purchaseOrderId: z.preprocess(emptyToUndefined, id.optional()),
    amount: pesos,
    dueDate: z.preprocess(emptyToUndefined, day.optional()),
    /** The date on the supplier's invoice (optional; the libro fiscal uses it). */
    invoiceDate: z.preprocess(emptyToUndefined, day.optional()),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.invoiceDate && v.kind !== 'SUPPLIER_INVOICE')
      ctx.addIssue({ code: 'custom', path: ['invoiceDate'], message: 'Solo las facturas de proveedor llevan fecha de factura' });
    if (v.kind === 'SUPPLIER_INVOICE' && !v.supplierId) ctx.addIssue({ code: 'custom', path: ['supplierId'], message: 'Elige el proveedor de la factura' });
    if (v.kind !== 'SUPPLIER_INVOICE' && (v.supplierId || v.purchaseOrderId)) {
      ctx.addIssue({ code: 'custom', path: ['supplierId'], message: 'Solo las facturas de proveedor llevan proveedor o pedido' });
    }
    if (v.purchaseOrderId && !v.supplierId) ctx.addIssue({ code: 'custom', path: ['purchaseOrderId'], message: 'Elige primero el proveedor del pedido' });
  });
export type PayableCreateInput = z.infer<typeof payableCreateSchema>;

/** `dueDate: null` removes the deadline. */
export const payableUpdateSchema = z
  .object({
    description: description.optional(),
    reference: optionalText(60).nullable().optional(),
    amount: pesos.optional(),
    dueDate: day.nullable().optional(),
    /** null removes it (the libro fiscal goes back to the day the bill was made). */
    invoiceDate: day.nullable().optional(),
  })
  .strict()
  .refine((v) => Object.values(v).some((value) => value !== undefined), 'Indica al menos un valor para cambiar');
export type PayableUpdateInput = z.infer<typeof payableUpdateSchema>;

/**
 * A payment: from which account it comes out (always chosen), how much and on which day (today when empty).
 * `settle` = this payment closes the bill whatever its amount (supplier prices change with the dollar): the bill's value becomes what
 * was really paid. Without it the payment is a partial one and cannot go over what is still owed.
 */
export const payablePaySchema = z
  .object({
    accountId: id,
    amount: pesos,
    day: z.preprocess(emptyToUndefined, day.optional()),
    note: optionalText(200),
    settle: z.boolean().optional(),
    /** The date on the supplier's invoice, typed when it arrives with the real value (optional). */
    invoiceDate: z.preprocess(emptyToUndefined, day.optional()),
  })
  .strict();
export type PayablePayInput = z.infer<typeof payablePaySchema>;

export const payableVoidSchema = z.object({ reason: z.string().trim().min(3, 'Escribe el motivo').max(200) }).strict();
export type PayableVoidInput = z.infer<typeof payableVoidSchema>;

export const payableListQuerySchema = z
  .object({ status: z.enum([...PAYABLE_STATUSES, 'ALL']).default('OPEN'), q: z.string().trim().max(100).optional() })
  .strict();
export type PayableListQuery = z.infer<typeof payableListQuerySchema>;

export const recurringCreateSchema = z
  .object({
    name: z.string().trim().min(3, 'Escribe el nombre').max(80).transform(toUpper),
    kind: z.enum(RECURRING_KINDS),
    amount: pesos,
    dueDay: z.number().int().min(1, 'Día entre 1 y 28').max(28, 'Día entre 1 y 28'),
  })
  .strict();
export const recurringUpdateSchema = recurringCreateSchema
  .partial()
  .extend({ isActive: z.boolean().optional() })
  .strict()
  .refine((v) => Object.values(v).some((value) => value !== undefined), 'Indica al menos un valor para cambiar');
export type RecurringCreateInput = z.infer<typeof recurringCreateSchema>;
export type RecurringUpdateInput = z.infer<typeof recurringUpdateSchema>;

export const generateRecurringSchema = z.object({ month }).strict();
export type GenerateRecurringInput = z.infer<typeof generateRecurringSchema>;
