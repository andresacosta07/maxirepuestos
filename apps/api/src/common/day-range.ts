import { BadRequestException } from '@nestjs/common';

// Colombia has no daylight saving time: Bogotá is always UTC-5.
const BOGOTA_OFFSET = '-05:00';

/** "2026-11-23" .. "2026-11-24" (shop days) -> UTC bounds for a createdAt filter. */
export function dayRange(from?: string, to?: string): { gte?: Date; lte?: Date } | undefined {
  const gte = from ? new Date(`${from}T00:00:00.000${BOGOTA_OFFSET}`) : undefined;
  const lte = to ? new Date(`${to}T23:59:59.999${BOGOTA_OFFSET}`) : undefined;
  if ((gte && Number.isNaN(gte.getTime())) || (lte && Number.isNaN(lte.getTime()))) {
    throw new BadRequestException('Fecha inválida');
  }
  if (gte && lte && gte > lte) throw new BadRequestException('La fecha "desde" no puede ser posterior a "hasta"');
  return gte || lte ? { ...(gte && { gte }), ...(lte && { lte }) } : undefined;
}
