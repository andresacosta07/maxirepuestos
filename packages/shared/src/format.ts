import { TIME_ZONE } from './constants';

const copFormatter = new Intl.NumberFormat('es-CO', {
  style: 'currency',
  currency: 'COP',
  maximumFractionDigits: 0,
});

/** Formats pesos as Colombian currency, e.g. 518000 -> "$ 518.000". */
export function formatCop(value: number): string {
  return copFormatter.format(value);
}

/** Formats a date in America/Bogota for display. */
export function formatDateTime(value: Date | string): string {
  return new Intl.DateTimeFormat('es-CO', {
    timeZone: TIME_ZONE,
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(value));
}
