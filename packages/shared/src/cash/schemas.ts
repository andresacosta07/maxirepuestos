import { z } from 'zod';

const id = z.string().trim().min(1).max(64);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida (AAAA-MM-DD)');
const pesos = z.number().int('Usa pesos enteros, sin decimales').min(0, 'No puede ser negativo').max(1_000_000_000, 'El valor es demasiado grande');
const positive = pesos.min(1, 'Escribe el valor');
const note = z.string().trim().min(3, 'Escribe una descripción o motivo').max(200);

/** The day the books start, what each account holds that day, and the lunch amount. Typed once by the owner. */
export const cashSetupSchema = z
  .object({
    openingDate: day,
    lunchAmount: pesos.max(1_000_000),
    balances: z
      .array(z.object({ accountId: id, amount: pesos }).strict())
      .min(1, 'Escribe el saldo de al menos una cuenta')
      .max(50),
  })
  .strict()
  .refine((v) => new Set(v.balances.map((b) => b.accountId)).size === v.balances.length, { path: ['balances'], message: 'Hay una cuenta repetida' });
export type CashSetupInput = z.infer<typeof cashSetupSchema>;

export const cashSettingsUpdateSchema = z
  .object({ lunchAmount: pesos.max(1_000_000).optional(), investmentKeep: pesos.optional() })
  .strict()
  .refine((v) => v.lunchAmount !== undefined || v.investmentKeep !== undefined, 'Indica al menos un valor para cambiar');
export type CashSettingsUpdateInput = z.infer<typeof cashSettingsUpdateSchema>;

/**
 * A movement typed by hand. A gasto always comes out of the cash (the server picks that account); fees and withdrawals say which
 * account; a discrepancy adjustment is signed (negative = missing) and needs a reason.
 */
export const cashEntryCreateSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('EXPENSE'), day, amount: positive, note }).strict(),
  z.object({ type: z.literal('FEE'), day, accountId: id, amount: positive, note }).strict(),
  z.object({ type: z.literal('WITHDRAWAL'), day, accountId: id, amount: positive, note }).strict(),
  z
    .object({
      type: z.literal('DISCREPANCY'),
      day,
      accountId: id,
      amount: z
        .number()
        .int('Usa pesos enteros')
        .min(-1_000_000_000)
        .max(1_000_000_000)
        .refine((v) => v !== 0, 'El valor no puede ser 0'),
      note,
    })
    .strict(),
]);
export type CashEntryCreateInput = z.infer<typeof cashEntryCreateSchema>;

export const cashTransferSchema = z
  .object({
    day,
    fromAccountId: id,
    toAccountId: id,
    amount: positive,
    note: z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? undefined : v), note.optional()),
  })
  .strict()
  .refine((v) => v.fromAccountId !== v.toAccountId, { path: ['toAccountId'], message: 'Elige dos cuentas distintas' });
export type CashTransferInput = z.infer<typeof cashTransferSchema>;

export const cashVoidSchema = z.object({ reason: note }).strict();
export type CashVoidInput = z.infer<typeof cashVoidSchema>;

/** Closing a day: what is really in each account, who gets lunch, and which account each refund comes out of. */
export const cashCloseSchema = z
  .object({
    counted: z
      .array(z.object({ accountId: id, amount: pesos }).strict())
      .min(1)
      .max(50),
    lunchSeller: z.boolean(),
    lunchMechanic: z.boolean(),
    refunds: z
      .array(z.object({ saleId: id, accountId: id }).strict())
      .max(200)
      .default([]),
  })
  .strict()
  .refine((v) => new Set(v.counted.map((c) => c.accountId)).size === v.counted.length, { path: ['counted'], message: 'Hay una cuenta repetida' });
export type CashCloseInput = z.infer<typeof cashCloseSchema>;

export const cashDayParamSchema = day;
export const cashReopenSchema = cashVoidSchema;
