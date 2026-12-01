import { BadRequestException } from '@nestjs/common';

// Colombia no tiene horario de verano: Bogotá siempre es UTC-5.
const BOGOTA_OFFSET = '-05:00';

/** El primer y el último instante de un día de la tienda (Bogotá). B-19 de AUDITORIA.md: se definen solo aquí. */
export const startOfDay = (day: string): Date => new Date(`${day}T00:00:00.000${BOGOTA_OFFSET}`);
export const endOfDay = (day: string): Date => new Date(`${day}T23:59:59.999${BOGOTA_OFFSET}`);

/** "2026-11-23" .. "2026-11-24" (días de la tienda) -> límites UTC para filtrar por createdAt. */
export function dayRange(from?: string, to?: string): { gte?: Date; lte?: Date } | undefined {
  const gte = from ? startOfDay(from) : undefined;
  const lte = to ? endOfDay(to) : undefined;
  if ((gte && Number.isNaN(gte.getTime())) || (lte && Number.isNaN(lte.getTime()))) {
    throw new BadRequestException('Fecha inválida');
  }
  if (gte && lte && gte > lte) throw new BadRequestException('La fecha "desde" no puede ser posterior a "hasta"');
  return gte || lte ? { ...(gte && { gte }), ...(lte && { lte }) } : undefined;
}
