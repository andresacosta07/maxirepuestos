import { z } from 'zod';

export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
export const MAX_IMPORT_ROWS = 5000;

/** Query of POST /imports/confirm. */
export const importConfirmQuerySchema = z
  .object({
    /** Also set the stock of products that already exist (as an adjustment movement). */
    updateStock: z.union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')]).default(false),
  })
  .strict();
export type ImportConfirmQuery = z.infer<typeof importConfirmQuerySchema>;
