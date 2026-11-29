import { z } from 'zod';
import { daysBetween } from '../cash/calc';

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida (AAAA-MM-DD)');

/** El rango más largo que se puede consultar de una vez (un año, contando un año bisiesto). */
export const DASHBOARD_MAX_DAYS = 366;

/** Para cuántos días se sugiere pedir según lo que se vende (la pantalla ofrece estas opciones). */
export const COVER_DAYS_OPTIONS = [15, 30, 45, 60] as const;
export const DEFAULT_COVER_DAYS = 30;

/** Filtros del tablero: rango de fechas (días de Bogotá), categoría opcional y para cuántos días sugerir el pedido. */
export const dashboardQuerySchema = z
  .object({
    from: day,
    to: day,
    categoryId: z.string().trim().min(1).max(64).optional(),
    coverDays: z.coerce.number().int().min(7, 'Mínimo 7 días').max(120, 'Máximo 120 días').default(DEFAULT_COVER_DAYS),
  })
  .strict()
  .refine((q) => q.from <= q.to, { path: ['from'], message: 'La fecha «desde» no puede ser posterior a «hasta»' })
  .refine((q) => daysBetween(q.from, q.to).length <= DASHBOARD_MAX_DAYS, { path: ['to'], message: 'El rango puede ser de hasta un año' });
export type DashboardQuery = z.infer<typeof dashboardQuerySchema>;
